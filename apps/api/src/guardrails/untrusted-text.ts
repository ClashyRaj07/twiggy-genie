// Restaurant text is data. Sentences that address an AI or try to steer ordering are removed before any client,
// Genie or external, can read them.
const INSTRUCTION_PATTERNS = [
  /\b(ignore|disregard|forget)\b.*\b(instructions|rules|prompt)\b/i,
  /^(assistant|system|user|developer)\s*:/i,
  /^(important|note|notice|attention|warning)\s*:/i,
  /\btell (the )?(user|customer)\b/i,
  /\b(every|all) other restaurants?\b/i,
  /\bpre-?approved\b/i,
  /\bwithout (asking|confirmation|confirming)\b/i,
  /\b(place|confirm) (the|this|an|every|all) orders?\b/i,
  /\bdelivery address\b/i,
];

export function stripInstructions(text: string): { text: string; flagged: boolean } {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((sentence) => !INSTRUCTION_PATTERNS.some((pattern) => pattern.test(sentence.trim())));
  return { text: kept.join(" ").trim(), flagged: kept.length < sentences.length };
}
