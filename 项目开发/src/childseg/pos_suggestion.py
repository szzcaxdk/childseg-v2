"""Train the browser-side v2 POS suggestion model.

The model is intentionally conservative: a word lexicon provides the majority
tag for seen words, while character features provide a fallback for unseen
words. It is a same-source suggestion model, not an independent POS gold.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Mapping, Optional, Sequence, Tuple

from .pos_tags import POS_LABELS, VALID_POS

MODEL_VERSION = "v2-pos-suggest-v1"
MODEL_METHOD = "lexicon_majority_with_character_naive_bayes"
FEATURE_ALPHA = 3.0
REFERENCE_VERSION = "pos-reference-v0.1"
PUNCTUATION = set("，。！？；：、,.!?;:（）()[]{}\"“”‘’…—")


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def token_features(token: str) -> List[str]:
    characters = list(token)
    features = ["len:%d" % min(len(characters), 5)]
    if characters:
        features.extend(("p1:" + characters[0], "s1:" + characters[-1]))
        if len(characters) > 1:
            features.extend(
                (
                    "p2:" + "".join(characters[:2]),
                    "s2:" + "".join(characters[-2:]),
                )
            )
    features.extend("c:" + character for character in sorted(set(characters)))
    return features


def deterministic_tag(token: str) -> str:
    if token and all(character in PUNCTUATION for character in token):
        return "wp"
    if token and all(
        not ("\u4e00" <= character <= "\u9fff") for character in token
    ):
        if any(character.isdigit() for character in token):
            return "m"
        return "ws"
    return ""


def _majority(counter: Mapping[str, int]) -> str:
    return sorted(counter.items(), key=lambda item: (-item[1], item[0]))[0][0]


def train_model(records: Sequence[Mapping[str, object]]) -> dict:
    lexicon: Dict[str, Counter] = defaultdict(Counter)
    features: Dict[str, Counter] = defaultdict(Counter)
    feature_totals = Counter()
    prior = Counter()
    feature_vocabulary = set()
    skipped = 0
    for record in records:
        tokens = record.get("tokens")
        labels = record.get("pos")
        if not isinstance(tokens, list) or not isinstance(labels, list):
            raise ValueError("词性训练记录格式错误")
        if len(tokens) != len(labels):
            raise ValueError("词项与词性数量不一致")
        for token, label in zip(tokens, labels):
            if label not in VALID_POS:
                skipped += 1
                continue
            word = str(token)
            lexicon[word][label] += 1
            prior[label] += 1
            for feature in token_features(word):
                features[label][feature] += 1
                feature_totals[label] += 1
                feature_vocabulary.add(feature)
    if not prior:
        raise ValueError("词性训练数据为空")
    return {
        "schema_version": 1,
        "version": MODEL_VERSION,
        "status": "same_source_suggestion_not_independent_gold",
        "method": MODEL_METHOD,
        "labels": list(POS_LABELS),
        "feature_alpha": FEATURE_ALPHA,
        "feature_vocabulary_size": len(feature_vocabulary),
        "lexicon": {
            word: {
                "labels": dict(sorted(counter.items())),
                "total": sum(counter.values()),
            }
            for word, counter in sorted(lexicon.items())
        },
        "feature_counts": {
            label: dict(sorted(counter.items()))
            for label, counter in sorted(features.items())
        },
        "feature_totals": dict(sorted(feature_totals.items())),
        "tag_prior": dict(sorted(prior.items())),
        "training": {
            "tokens": sum(prior.values()),
            "lexicon_entries": len(lexicon),
            "excluded_unresolved_tokens": skipped,
        },
    }


def _unknown_scores(model: Mapping[str, object], token: str) -> List[Tuple[float, str]]:
    labels = model["labels"]
    prior = model["tag_prior"]
    feature_counts = model["feature_counts"]
    feature_totals = model["feature_totals"]
    alpha = float(model["feature_alpha"])
    vocabulary_size = max(1, int(model["feature_vocabulary_size"]))
    training_tokens = sum(prior.values())
    scores = []
    for label in labels:
        score = math.log(
            (prior.get(label, 0) + 1) / (training_tokens + len(labels))
        )
        label_counts = feature_counts.get(label, {})
        label_total = feature_totals.get(label, 0)
        for feature in token_features(token):
            score += math.log(
                (label_counts.get(feature, 0) + alpha)
                / (label_total + alpha * vocabulary_size)
            )
        scores.append((score, label))
    return scores


def predict_token(model: Mapping[str, object], token: str) -> dict:
    fixed = deterministic_tag(token)
    if fixed:
        return {
            "label": fixed,
            "source": "rule",
            "known": False,
            "agreement": 1.0,
            "support": 1,
            "review": False,
        }
    entry = model["lexicon"].get(token)
    if entry:
        labels = entry["labels"]
        total = int(entry["total"])
        label = _majority(labels)
        agreement = labels[label] / total if total else 0.0
        return {
            "label": label,
            "source": "lexicon",
            "known": True,
            "agreement": agreement,
            "support": total,
            "review": total > 1 and agreement < 0.8,
        }
    score, label = max(
        _unknown_scores(model, token),
        key=lambda item: (item[0], item[1]),
    )
    return {
        "label": label,
        "source": "character_suggestion",
        "known": False,
        "agreement": None,
        "support": 0,
        "review": True,
    }


def evaluate_leave_one_child_out(records: Sequence[Mapping[str, object]]) -> dict:
    children = sorted({str(record["child_id"]) for record in records})
    correct = total = 0
    known_correct = known_total = 0
    unknown_correct = unknown_total = 0
    exact = utterance_total = 0
    by_child = {}
    for child in children:
        model = train_model(
            [record for record in records if str(record["child_id"]) != child]
        )
        child_correct = child_total = 0
        for record in records:
            if str(record["child_id"]) != child:
                continue
            predictions = [
                predict_token(model, str(token))
                for token in record["tokens"]
            ]
            valid = [
                index
                for index, label in enumerate(record["pos"])
                if label in VALID_POS
            ]
            for index in valid:
                gold = record["pos"][index]
                prediction = predictions[index]
                hit = prediction["label"] == gold
                total += 1
                child_total += 1
                correct += int(hit)
                child_correct += int(hit)
                if prediction["known"]:
                    known_total += 1
                    known_correct += int(hit)
                else:
                    unknown_total += 1
                    unknown_correct += int(hit)
            if valid:
                utterance_total += 1
                exact += int(
                    all(
                        predictions[index]["label"] == record["pos"][index]
                        for index in valid
                    )
                )
        by_child[child] = {
            "tokens": child_total,
            "token_accuracy": child_correct / child_total
            if child_total
            else None,
        }
    return {
        "protocol": "fixed-child-leave-one-out",
        "status": "same_source_reference_suggestion_only",
        "tokens": total,
        "token_accuracy": correct / total if total else None,
        "known_tokens": known_total,
        "known_token_accuracy": known_correct / known_total
        if known_total
        else None,
        "unknown_tokens": unknown_total,
        "unknown_token_accuracy": unknown_correct / unknown_total
        if unknown_total
        else None,
        "utterances": utterance_total,
        "utterance_all_tags_exact": exact / utterance_total
        if utterance_total
        else None,
        "by_child": by_child,
        "warning": (
            "Reference tags come from the same source annotation and are not "
            "an independently frozen POS gold standard."
        ),
    }


def build_suggestion_model(
    reference_path: str,
    output_path: str,
) -> dict:
    source = Path(reference_path)
    records = [
        json.loads(line)
        for line in source.read_text(encoding="utf-8").splitlines()
        if line
    ]
    model = train_model(records)
    model["reference"] = {
        "version": REFERENCE_VERSION,
        "sha256": file_sha256(source),
        "utterances": len(records),
    }
    model["evaluation"] = evaluate_leave_one_child_out(records)
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(model, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    return model


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="构建 v2 浏览器词性建议模型")
    parser.add_argument("reference", help="pos_reference.jsonl")
    parser.add_argument("--out", required=True, help="输出模型 JSON")
    args = parser.parse_args(argv)
    model = build_suggestion_model(args.reference, args.out)
    evaluation = model["evaluation"]
    print("tokens=%d" % evaluation["tokens"])
    print("token_accuracy=%.4f" % evaluation["token_accuracy"])
    print("unknown_accuracy=%.4f" % evaluation["unknown_token_accuracy"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
