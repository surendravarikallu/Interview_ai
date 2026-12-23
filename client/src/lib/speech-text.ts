/**
 * Pure text helpers for the interview's speech input and output.
 */

/** Words the speech recogniser commonly mishears, keyed in lower case. */
const TECH_TERMS: Record<string, string> = {
  "re act": "React",
  "knowed": "Node",
  "node jess": "Node.js",
  "typescript": "TypeScript",
  "javascript": "JavaScript",
  "pay thon": "Python",
  "sequel": "SQL",
  "post grass": "PostgreSQL",
  "mongodeebee": "MongoDB",
  "express jess": "Express.js",
  "skill knocks": "Skillnox",
  "get hub": "GitHub",
  "get lab": "GitLab",
  "docker": "Docker",
  "kubernetes": "Kubernetes",
  "aws": "AWS",
  "azure": "Azure",
  "api": "API",
  "rest api": "REST API",
  "json": "JSON",
  "html": "HTML",
  "css": "CSS",
  // Common misheard roll number patterns (Indian college IDs)
  "23 jk": "23JK",
  "twenty three jk": "23JK",
  "23 j k": "23JK",
  "24 jk": "24JK",
  "twenty four jk": "24JK",
  "1a": "1A",
  "one a": "1A",
  "05 h4": "05H4",
  "05 i7": "05I7",
  "05 h 4": "05H4",
  "05 i 7": "05I7",
  "zero five": "05",
  "o five": "05",
  // Common tech terms said with Indian accent
  "my sequel": "MySQL",
  "no js": "Node.js",
  "express js": "Express.js",
  "next js": "Next.js",
  "react js": "React.js",
  "angular js": "AngularJS",
  "mongo db": "MongoDB",
  "no sequel": "NoSQL",
  "github": "GitHub",
  "gitlab": "GitLab",
  "vs code": "VS Code",
  "c++": "C++",
  "c sharp": "C#"
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Longest first, so "my sequel" wins over "sequel". Lookarounds instead of \b, which cannot match after "c++".
const TECH_TERM_PATTERN = new RegExp(
  `(?<![\\w])(?:${Object.keys(TECH_TERMS).sort((a, b) => b.length - a.length).map(escapeRegExp).join("|")})(?![\\w])`,
  "gi",
);

/** Joins roll numbers spoken in pieces: "23 JK 1A 05 H4" becomes "23JK1A05H4". */
function normalizeRollNumbers(text: string): string {
  return text.replace(
    /\b(2[34])\s*([Jj][Kk])\s*(1\s*[Aa])\s*(0\s*[0-9])\s*([A-Za-z]\s*[0-9A-Za-z]?)\b/g,
    (_match, ...parts) => parts.slice(0, 5).join("").replace(/\s+/g, "").toUpperCase(),
  );
}

export function cleanupTranscript(text: string): string {
  return normalizeRollNumbers(text.replace(TECH_TERM_PATTERN, (term) => TECH_TERMS[term.toLowerCase()] ?? term));
}

/**
 * Splits text into sentence-sized pieces for the browser voice.
 * Chrome silently stops long utterances after about 15 seconds, so each piece must stay well under that.
 */
export function splitForSpeech(text: string, maxChars = 160): string[] {
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    if (current) chunks.push(current);
    current = "";
  };
  for (const sentence of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?;:])\s+/)) {
    if (current && current.length + 1 + sentence.length > maxChars) flush();
    for (const word of sentence.split(" ")) {
      if (current && current.length + 1 + word.length > maxChars) flush();
      current = current ? `${current} ${word}` : word;
    }
  }
  flush();
  return chunks;
}

/** Upper bound for speaking `text`, used only to recover if the browser never reports the end. */
export function maxSpeechMs(text: string): number {
  return 5000 + text.length * 130;
}
