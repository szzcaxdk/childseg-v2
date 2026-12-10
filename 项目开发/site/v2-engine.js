const MAX_WORD_LENGTH = 8;
const CHARACTER_SMOOTHING = 0.1;
const LENGTH_SMOOTHING = 0.5;

function sumCounts(counts) {
  return Object.values(counts).reduce(
    (total, count) => total + Number(count),
    0
  );
}

function characterLength(value) {
  return Array.from(value).length;
}

export class V2Engine {
  constructor(payload) {
    if (
      payload?.model_type !==
      "lexicon-unigram-with-unknown-length-prior"
    ) {
      throw new Error("不是受支持的 v2 词一元分词模型");
    }

    this.modelType = payload.model_type;
    this.wordCounts = new Map(Object.entries(payload.word_counts || {}));
    this.characterCounts = new Map(
      Object.entries(payload.character_counts || {})
    );
    this.lengthCounts = new Map(
      Object.entries(payload.length_counts || {}).map(([length, count]) => [
        Number(length),
        Number(count),
      ])
    );
    this.unknownWordPenalty = Number(payload.unknown_word_penalty ?? -4);
    this.unknownLengthWeight = Number(payload.unknown_length_weight ?? 3);
    this.maxWordLength = Number(payload.max_word_length ?? MAX_WORD_LENGTH);

    this.totalWordOccurrences = sumCounts(payload.word_counts || {});
    this.totalCharacterOccurrences = sumCounts(
      payload.character_counts || {}
    );
    this.totalLengthOccurrences = sumCounts(payload.length_counts || {});

    const wordDenominator =
      this.totalWordOccurrences + Math.max(1, this.wordCounts.size);
    const characterDenominator =
      this.totalCharacterOccurrences +
      CHARACTER_SMOOTHING * Math.max(1, this.characterCounts.size);
    const lengthDenominator =
      this.totalLengthOccurrences + Math.max(1, this.lengthCounts.size);

    this.wordScores = new Map();
    for (const [word, count] of this.wordCounts) {
      this.wordScores.set(word, Math.log(count / wordDenominator));
    }

    this.characterScores = new Map();
    for (const [character, count] of this.characterCounts) {
      this.characterScores.set(
        character,
        Math.log((count + CHARACTER_SMOOTHING) / characterDenominator)
      );
    }
    this.defaultCharacterScore = Math.log(
      CHARACTER_SMOOTHING / characterDenominator
    );

    this.lengthScores = new Map();
    for (let length = 1; length <= this.maxWordLength; length += 1) {
      this.lengthScores.set(
        length,
        Math.log(
          ((this.lengthCounts.get(length) || 0) + LENGTH_SMOOTHING) /
            lengthDenominator
        )
      );
    }
  }

  static async fromUrl(url) {
    const response = await fetch(url, { cache: "force-cache" });
    if (!response.ok) {
      throw new Error(`无法加载 v2 模型（HTTP ${response.status}）`);
    }
    const modelText = await response.text();
    let sha256 = "";
    if (globalThis.crypto?.subtle) {
      const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(modelText)
      );
      sha256 = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
    return { engine: new V2Engine(JSON.parse(modelText)), sha256 };
  }

  isKnown(word) {
    return this.wordCounts.has(word);
  }

  unknownWordScore(word) {
    const characters = Array.from(word);
    const lengthScore =
      this.lengthScores.get(characters.length) ??
      this.lengthScores.get(this.maxWordLength);
    const characterScore = characters.reduce(
      (total, character) =>
        total +
        (this.characterScores.get(character) ?? this.defaultCharacterScore),
      0
    );
    return (
      this.unknownWordPenalty +
      this.unknownLengthWeight * lengthScore +
      characterScore
    );
  }

  wordScore(word) {
    return this.wordScores.get(word) ?? this.unknownWordScore(word);
  }

  segmentWithScore(text) {
    const characters = Array.from(text);
    if (!characters.length) {
      return { tokens: [], score: 0 };
    }

    const bestScores = new Array(characters.length + 1).fill(-1e100);
    const previousStart = new Array(characters.length + 1).fill(-1);
    bestScores[0] = 0;

    for (let end = 1; end <= characters.length; end += 1) {
      const longestWord = Math.min(this.maxWordLength, end);
      for (let wordLength = 1; wordLength <= longestWord; wordLength += 1) {
        const start = end - wordLength;
        if (bestScores[start] === -1e100) continue;
        const word = characters.slice(start, end).join("");
        const score = bestScores[start] + this.wordScore(word);
        if (score > bestScores[end]) {
          bestScores[end] = score;
          previousStart[end] = start;
        }
      }
    }

    const tokens = [];
    let end = characters.length;
    while (end > 0) {
      const start = previousStart[end];
      if (start < 0) {
        throw new Error("v2 输出包含无法回溯的路径");
      }
      tokens.push(characters.slice(start, end).join(""));
      end = start;
    }
    tokens.reverse();
    if (!tokens || tokens.join("") !== text) {
      throw new Error("v2 输出无法逐字还原原文");
    }
    return { tokens, score: bestScores[characters.length] };
  }

  analyze(text) {
    const { tokens, score } = this.segmentWithScore(text);
    const tokenDetails = tokens.map((token) => ({
      token,
      known: this.isKnown(token),
      score: this.wordScore(token),
    }));
    const unknownTokens = tokenDetails
      .filter((item) => !item.known)
      .map((item) => item.token);
    const reliability = unknownTokens.length
      ? {
          code: "contains_unknown",
          label: "包含未登录预测词",
          referenceExactRate: 181 / 313,
          referenceCorrect: 181,
          referenceTotal: 313,
        }
      : {
          code: "all_known",
          label: "全部预测词属于训练词表",
          referenceExactRate: 256 / 272,
          referenceCorrect: 256,
          referenceTotal: 272,
        };

    return {
      tokens,
      rawPathScore: score,
      tokenDetails,
      unknownTokens,
      reviewRequired: unknownTokens.length > 0,
      reliability,
    };
  }
}

export function projectPos(targetTokens, sourceTokens, sourcePos) {
  if (!sourceTokens?.length || !sourcePos?.length) return [];
  const spans = [];
  let cursor = 0;
  sourceTokens.forEach((token, index) => {
    const length = characterLength(token);
    spans.push({
      start: cursor,
      end: cursor + length,
      pos: sourcePos[index] || "x",
    });
    cursor += length;
  });

  cursor = 0;
  return targetTokens.map((token) => {
    const start = cursor;
    cursor += characterLength(token);
    const scores = new Map();
    for (const span of spans) {
      const overlap =
        Math.min(cursor, span.end) - Math.max(start, span.start);
      if (overlap > 0) {
        scores.set(span.pos, (scores.get(span.pos) || 0) + overlap);
      }
    }
    if (!scores.size) return "x";
    return Array.from(scores.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    })[0][0];
  });
}
