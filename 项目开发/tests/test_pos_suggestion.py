import unittest

from childseg.pos_suggestion import (
    build_suggestion_model,
    predict_token,
    train_model,
)


class POSsuggestionTests(unittest.TestCase):
    def records(self):
        return [
            {
                "child_id": "1",
                "tokens": ["妈妈", "喜欢", "巧克力", "。"],
                "pos": ["ng", "vm", "ng", "wp"],
            },
            {
                "child_id": "2",
                "tokens": ["妈妈", "吃", "苹果", "。"],
                "pos": ["ng", "vg", "ng", "wp"],
            },
            {
                "child_id": "3",
                "tokens": ["他", "喜欢", "苹果", "吗", "？"],
                "pos": ["r", "vm", "ng", "y", "wp"],
            },
        ]

    def test_known_word_uses_majority_lexicon_tag(self):
        model = train_model(self.records())
        prediction = predict_token(model, "喜欢")
        self.assertEqual(prediction["label"], "vm")
        self.assertEqual(prediction["source"], "lexicon")
        self.assertEqual(prediction["support"], 2)

    def test_punctuation_is_deterministic(self):
        model = train_model(self.records())
        self.assertEqual(predict_token(model, "...")["label"], "wp")

    def test_unseen_word_requires_review(self):
        model = train_model(self.records())
        prediction = predict_token(model, "外星飞船")
        self.assertIn(prediction["label"], model["labels"])
        self.assertEqual(prediction["source"], "character_suggestion")
        self.assertTrue(prediction["review"])

    def test_builder_reports_same_source_leave_one_child_out_metrics(self):
        from pathlib import Path
        import json
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "pos.jsonl"
            output = Path(tmp) / "model.json"
            source.write_text(
                "\n".join(
                    json.dumps(record, ensure_ascii=False)
                    for record in self.records()
                )
                + "\n",
                encoding="utf-8",
            )
            model = build_suggestion_model(str(source), str(output))
            self.assertEqual(model["evaluation"]["tokens"], 13)
            self.assertEqual(
                model["evaluation"]["status"],
                "same_source_reference_suggestion_only",
            )
            self.assertTrue(output.is_file())


if __name__ == "__main__":
    unittest.main()
