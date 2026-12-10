export class V2PosTagger {
  constructor(payload) {
    if (payload?.version !== "v2-pos-suggest-v1") {
      throw new Error("不是受支持的 v2 词性建议模型");
    }
    this.payload = payload;
    this.labels = payload.labels;
  }

  static async fromUrl(url) {
    const response = await fetch(url, { cache: "force-cache" });
    if (!response.ok) {
      throw new Error(`无法加载 v2 词性建议模型（HTTP ${response.status}）`);
    }
    const text = await response.text();
    let sha256 = "";
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(text)
      );
      sha256 = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
    return { tagger: new V2PosTagger(JSON.parse(text)), sha256 };
  }

  static deterministicTag(token) {
    const punctuation = new Set("，。！？；：、,.!?;:（）()[]{}\"“”‘’…—");
    if (token && Array.from(token).every((character) => punctuation.has(character))) {
      return "wp";
    }
    if (
      token &&
      Array.from(token).every(
        (character) => !/\p{Script=Han}/u.test(character)
      )
    ) {
      return Array.from(token).some((character) => /\d/.test(character))
        ? "m"
        : "ws";
    }
    return "";
  }

  static features(token) {
    const characters = Array.from(token);
    const features = [`len:${Math.min(characters.length, 5)}`];
    if (characters.length) {
      features.push(`p1:${characters[0]}`, `s1:${characters.at(-1)}`);
      if (characters.length > 1) {
        features.push(
          `p2:${characters.slice(0, 2).join("")}`,
          `s2:${characters.slice(-2).join("")}`
        );
      }
    }
    for (const character of new Set(characters)) {
      features.push(`c:${character}`);
    }
    return features;
  }

  tagToken(token) {
    const fixed = V2PosTagger.deterministicTag(token);
    if (fixed) {
      return {
        token,
        pos: fixed,
        source: "rule",
        known: false,
        agreement: 1,
        support: 1,
        review: false,
      };
    }

    const entry = this.payload.lexicon[token];
    if (entry) {
      const labels = Object.entries(entry.labels).sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0]);
      });
      const label = labels[0][0];
      const total = Number(entry.total);
      const agreement = total ? labels[0][1] / total : 0;
      return {
        token,
        pos: label,
        source: "lexicon",
        known: true,
        agreement,
        support: total,
        review: total > 1 && agreement < 0.8,
      };
    }

    const prior = this.payload.tag_prior;
    const featureCounts = this.payload.feature_counts;
    const featureTotals = this.payload.feature_totals;
    const alpha = Number(this.payload.feature_alpha);
    const vocabularySize = Math.max(
      1,
      Number(this.payload.feature_vocabulary_size)
    );
    const trainingTokens = Object.values(prior).reduce(
      (total, count) => total + count,
      0
    );
    const tokenFeatures = V2PosTagger.features(token);
    let best = null;
    for (const label of this.labels) {
      const counts = featureCounts[label] || {};
      const labelTotal = featureTotals[label] || 0;
      let score = Math.log(
        ((prior[label] || 0) + 1) / (trainingTokens + this.labels.length)
      );
      for (const feature of tokenFeatures) {
        score += Math.log(
          ((counts[feature] || 0) + alpha) /
            (labelTotal + alpha * vocabularySize)
        );
      }
      if (!best || score > best.score || (score === best.score && label < best.pos)) {
        best = { score, pos: label };
      }
    }
    return {
      token,
      pos: best.pos,
      source: "character_suggestion",
      known: false,
      agreement: null,
      support: 0,
      review: true,
    };
  }

  tagTokens(tokens) {
    const details = tokens.map((token) => this.tagToken(token));
    return {
      pos: details.map((item) => item.pos),
      posDetails: details,
      posReviewRequired: details.some((item) => item.review),
    };
  }
}
