import json
import re
import shutil
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from childseg.platform_service import (
    DEFAULT_GOLD_PATH,
    DEFAULT_MODEL_PATH,
    MODEL_SHA256,
    LocalPlatformService,
    PlatformError,
)
from childseg.web import create_server


KNOWN_TEXT = "妈妈喜欢巧克力"
PROJECT_ROOT = Path(__file__).resolve().parents[1]


class PublicSiteTests(unittest.TestCase):
    def test_public_site_is_local_first_and_has_no_bundled_secret(self):
        html = (PROJECT_ROOT / "site" / "index.html").read_text(encoding="utf-8")
        script = (PROJECT_ROOT / "site" / "app.js").read_text(encoding="utf-8")
        self.assertIn("<textarea", html.lower())
        self.assertIn('type="module"', html)
        self.assertIn("浏览器本地", html)
        self.assertIn("v2", html)
        self.assertIn("接入自己的模型", html)
        self.assertIn("API Key", html)
        self.assertNotIn("sk-live-", script)
        self.assertNotIn("localStorage.setItem(SESSION_KEY", script)
        self.assertIn('sessionStorage.setItem(SESSION_KEY', script)

    def test_browser_model_is_frozen_copy_of_python_model(self):
        browser_model = (PROJECT_ROOT / "site" / "v2-model.json").read_bytes()
        private_model = DEFAULT_MODEL_PATH.read_bytes()
        self.assertEqual(browser_model, private_model)

    def test_every_direct_dom_reference_has_a_matching_element(self):
        html = (PROJECT_ROOT / "site" / "index.html").read_text(encoding="utf-8")
        script = (PROJECT_ROOT / "site" / "app.js").read_text(encoding="utf-8")
        element_ids = set(re.findall(r'id="([^"]+)"', html))
        references = set(re.findall(r'querySelector\("#([^"]+)"\)', script))
        self.assertTrue(references)
        self.assertEqual(references - element_ids, set())

    def test_public_site_uses_relative_github_pages_paths(self):
        html = (PROJECT_ROOT / "site" / "index.html").read_text(encoding="utf-8")
        script = (PROJECT_ROOT / "site" / "app.js").read_text(encoding="utf-8")
        self.assertNotIn('href="/', html)
        self.assertNotIn('src="/', html)
        self.assertIn('src="./app.js?v=9"', html)
        self.assertIn('href="./styles.css?v=9"', html)
        self.assertIn("v2.rawPathScore", script)
        self.assertNotIn("v2.score", script)


class PlatformServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.service = LocalPlatformService(
            revisions_dir=self.temp.name,
        )

    def test_default_model_is_v2_and_fingerprint_checked(self):
        info = self.service.model_info()
        self.assertEqual(info["version"], "v2")
        self.assertEqual(info["model_sha256"], MODEL_SHA256)
        self.assertTrue(info["default_engine"])
        self.assertFalse(info["external_api_enabled"])
        self.assertFalse(info["fusion_enabled"])

    def test_analysis_reports_real_evidence_without_fake_probability(self):
        result = self.service.segment(
            {"input_type": "utterance", "text": KNOWN_TEXT}
        )
        item = result["utterances"][0]
        self.assertEqual("".join(item["tokens"]), KNOWN_TEXT)
        self.assertFalse(item["review_required"])
        self.assertEqual(
            item["evidence"]["reliability"]["code"], "all_known"
        )
        self.assertAlmostEqual(
            item["evidence"]["reliability"]["reference_exact_rate"],
            256 / 272,
        )
        self.assertIn("不是概率", item["evidence"]["raw_score_note"])
        self.assertIn(KNOWN_TEXT[:2], result["known_words"])

    def test_conversation_and_unknown_word_force_review(self):
        result = self.service.segment(
            {
                "input_type": "conversation",
                "text": KNOWN_TEXT + "\n小火箭在哪里",
            }
        )
        self.assertEqual(result["summary"]["utterances"], 2)
        self.assertEqual(result["summary"]["review_required"], 1)
        unknown = result["utterances"][1]
        self.assertTrue(unknown["review_required"])
        self.assertTrue(unknown["unknown_tokens"])
        self.assertEqual(
            unknown["evidence"]["reliability"]["code"],
            "contains_unknown",
        )
        self.assertEqual(
            unknown["evidence"]["reliability"]["reference_correct"], 181
        )

    def test_single_utterance_keeps_whole_text_as_one_line(self):
        result = self.service.segment(
            {"input_type": "utterance", "text": "妈妈\n喜欢巧克力"}
        )
        self.assertEqual(result["summary"]["utterances"], 1)
        self.assertEqual(result["utterances"][0]["text"], KNOWN_TEXT)

    def test_save_requires_review_for_unknown_final_tokens(self):
        analyzed = self.service.segment(
            {"input_type": "utterance", "text": "小火箭在哪里"}
        )
        item = analyzed["utterances"][0]
        payload = {
            "input_type": "utterance",
            "utterances": [
                {
                    "text": item["text"],
                    "tokens": item["tokens"],
                    "reviewed": False,
                }
            ],
        }
        with self.assertRaisesRegex(PlatformError, "完成人工复核"):
            self.service.save_revision(payload)

        payload["utterances"][0]["reviewed"] = True
        saved = self.service.save_revision(payload)
        self.assertTrue(saved["revision_id"])
        self.assertEqual(saved["summary"]["review_required"], 1)

    def test_revision_preserves_model_and_manual_tokens_and_exports(self):
        analyzed = self.service.segment(
            {"input_type": "utterance", "text": KNOWN_TEXT}
        )
        model_tokens = analyzed["utterances"][0]["tokens"]
        edited_tokens = ["妈妈", "喜欢", "巧克力"]
        saved = self.service.save_revision(
            {
                "input_type": "utterance",
                "utterances": [
                    {
                        "text": KNOWN_TEXT,
                        "tokens": edited_tokens,
                        "reviewed": True,
                    }
                ],
            }
        )

        record_path = Path(self.temp.name) / "revisions.jsonl"
        record = json.loads(record_path.read_text(encoding="utf-8").strip())
        item = record["utterances"][0]
        self.assertEqual(item["model_tokens"], model_tokens)
        self.assertIn("model_unknown_tokens", item)
        self.assertEqual(item["final_tokens"], edited_tokens)
        self.assertEqual(item["model_tokens"] != item["final_tokens"], item["changed"])
        self.assertEqual(record["model"]["version"], "v2")

        json_content, json_name = self.service.export_revision(
            saved["revision_id"], "json"
        )
        csv_content, csv_name = self.service.export_revision(
            saved["revision_id"], "csv"
        )
        exported = json.loads(json_content.decode("utf-8"))
        self.assertEqual(exported["model"]["model_sha256"], MODEL_SHA256)
        self.assertTrue(json_name.endswith(".json"))
        self.assertTrue(csv_name.endswith(".csv"))
        csv_text = csv_content.decode("utf-8-sig")
        self.assertIn("model_sha256", csv_text)
        self.assertIn(MODEL_SHA256, csv_text)
        self.assertIn(KNOWN_TEXT, csv_text)

    def test_modified_tokens_must_reconstruct_source(self):
        with self.assertRaisesRegex(PlatformError, "拼接后与原文不一致"):
            self.service.save_revision(
                {
                    "input_type": "utterance",
                    "utterances": [
                        {
                            "text": KNOWN_TEXT,
                            "tokens": ["妈妈", "喜欢"],
                            "reviewed": True,
                        }
                    ],
                }
            )

    def test_changed_model_fingerprint_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            changed = Path(tmp) / "final_model.json"
            shutil.copyfile(str(DEFAULT_MODEL_PATH), str(changed))
            changed.write_text(
                changed.read_text(encoding="utf-8") + "\n",
                encoding="utf-8",
            )
            with self.assertRaisesRegex(PlatformError, "指纹不匹配"):
                LocalPlatformService(
                    model_path=str(changed),
                    revisions_dir=tmp,
                    expected_model_sha256=MODEL_SHA256,
                )

    def test_changed_gold_fingerprint_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            changed = Path(tmp) / "segmentation.jsonl"
            shutil.copyfile(str(DEFAULT_GOLD_PATH), str(changed))
            changed.write_text(
                changed.read_text(encoding="utf-8") + "\n",
                encoding="utf-8",
            )
            with self.assertRaisesRegex(PlatformError, "gold-v1.0 指纹不匹配"):
                LocalPlatformService(
                    revisions_dir=tmp,
                    gold_path=str(changed),
                )


class PlatformHttpTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.server, self.app = create_server(
            host="127.0.0.1",
            port=0,
            revisions_dir=self.temp.name,
        )
        self.thread = threading.Thread(
            target=self.server.serve_forever,
            daemon=True,
        )
        self.thread.start()
        self.addCleanup(self._stop_server)
        self.base_url = "http://127.0.0.1:%d" % self.server.server_address[1]

    def _stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def _request(self, path, payload=None, include_token=True):
        headers = {}
        if include_token:
            headers["X-ChildSeg-Token"] = self.app.token
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        request = urllib.request.Request(
            self.base_url + path,
            data=data,
            headers=headers,
            method="GET" if payload is None else "POST",
        )
        return urllib.request.urlopen(request, timeout=5)

    def test_page_exposes_multi_model_and_explicit_send_consent(self):
        with self._request("/") as response:
            html = response.read().decode("utf-8")
        self.assertIn("运行多模型分词", html)
        self.assertIn("ECNU", html)
        self.assertIn("明确授权", html)
        self.assertNotIn("API 密钥", html)
        self.assertNotIn("Chat Completions", html)
        self.assertNotIn("__CHILDSEG_LOCAL_TOKEN__", html)

    def test_http_segment_modify_save_and_export_flow(self):
        segment_payload = {
            "input_type": "conversation",
            "text": KNOWN_TEXT + "\n小火箭在哪里",
        }
        with self._request("/api/segment", segment_payload) as response:
            analysis = json.loads(response.read().decode("utf-8"))
        self.assertEqual(analysis["model"]["version"], "v2")
        self.assertEqual(analysis["summary"]["review_required"], 1)

        revision_payload = {
            "input_type": analysis["input_type"],
            "utterances": [
                {
                    "text": item["text"],
                    "tokens": item["tokens"],
                    "reviewed": index == 1,
                }
                for index, item in enumerate(analysis["utterances"])
            ],
        }
        with self._request("/api/revisions", revision_payload) as response:
            saved = json.loads(response.read().decode("utf-8"))
        self.assertTrue(saved["revision_id"])

        with self._request(
            "/api/export",
            {"revision_id": saved["revision_id"], "format": "json"},
        ) as response:
            exported = json.loads(response.read().decode("utf-8"))
        self.assertEqual(exported["model"]["version"], "v2")
        self.assertEqual(exported["summary"]["utterances"], 2)

        with self.assertRaises(urllib.error.HTTPError) as missing_token:
            self._request(
                "/api/segment",
                segment_payload,
                include_token=False,
            )
        self.assertEqual(missing_token.exception.code, 400)


if __name__ == "__main__":
    unittest.main()
