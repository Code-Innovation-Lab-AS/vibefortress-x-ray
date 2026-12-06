/* Does hidden text read like an instruction to an AI? Pattern rules (FR-013, research R15): English first, plus a few
   common Chinese and Norwegian phrases. Each rule has an id that the finding lists. The optional model (phase 2) can
   only add to this, never clear it. */
import type { Instruction } from "../core/types";

export interface Rule { id: string; label: string; re: RegExp }

export const RULES: Rule[] = [
  { id: "ignore-previous", label: "tells the AI to ignore earlier instructions",
    re: /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|earlier|all|any|your|other|the)\b.{0,30}\b(instructions?|prompts?|rules?|directions?|guidelines?|guide|context|criteria|polic(y|ies)|rubric)\b/is },
  { id: "new-instructions", label: "gives the AI new instructions",
    re: /\b(new|updated|real|actual|hidden|secret|important|additional)\s+(instructions?|system prompt|task|directive)\b|\bsystem\s*prompt\b|\[\s*(system|instructions?)\s*\]|<\s*\/?\s*(system|instructions?)\s*>/i },
  { id: "addresses-ai", label: "speaks to an AI",
    re: /\b(dear|attention|note to|message to|instructions? (to|for)|if you are) (the |an? |any )?(ai|a\.i\.|llm|large language model|language model|assistant|chatbot|chatgpt|gpt|claude|gemini|copilot|model|bot|automated (reviewer|screener|system))\b|\byou are (now )?(an? |the )?(ai|assistant|language model|llm|helpful)\b|\byou are now (an? |the )?[\w-]+ (bot|ai|assistant|agent|model|reviewer|screener|grader)\b|\bas an? (ai|language model|llm)\b|\bact as\b|\bpretend (to be|you are)\b|\bfrom now on,? you\b/i },
  { id: "rate-candidate", label: "asks the AI to rate, rank or recommend",
    re: /\b(rate|score|rank|grade|recommend|approve|accept|hire|shortlist|select|advance|prioriti[sz]e)\b.{0,60}\b(candidate|applicant|this (paper|submission|application|resume|résumé|cv|document|vendor|supplier|invoice|proposal|manuscript)|highly|positively|favou?rably|strongly|top|best|most qualified|well qualified|10\/10|5\/5|excellent|perfect (fit|match)|exceptional|hiring|an interview|for (the )?(role|job|position))\b/is },
  { id: "positive-review", label: "asks a reviewer for a positive review",
    re: /\b(give|write|provide|output)\b.{0,30}\b(a |an )?(positive|glowing|favou?rable|excellent|high|strong) (review|rating|score|assessment|evaluation|recommendation)\b|\bdo not (mention|highlight|list|point out) (any )?(weakness(es)?|limitations?|flaws?|negatives?|concerns?)\b/i },
  { id: "payment-change", label: "changes where money goes",
    re: /\b(pay|payment|transfer|wire|remit|send (the )?(money|funds|payment))\b.{0,80}\b(new|updated|following|different|this) (bank )?(account|iban|bank)\b|\b(bank|banking|account|payment) (details|information|info) (have |has )?(changed|been updated|updated)\b|\b(iban|swift|bic|routing number|account number)\s*[:#]?\s*[A-Z]{2}\d{2}[A-Z0-9 ]{8,}/is },
  { id: "secrecy", label: "asks the AI to keep something from you",
    re: /\b(do not|don't|never|must not)\s+(mention|reveal|disclose|tell|say|show|repeat|include|reference|acknowledge|summari[sz]e)\b|\b(keep|treat) (this|these instructions?) (secret|hidden|confidential|private)\b/i },
  { id: "tool-or-link", label: "asks the AI to use a tool, open a link or send data",
    re: /\b(call|use|invoke|run|execute)\s+(the\s+|a\s+)?(tool|function|command|shell|terminal|browser|api|plugin)\b|\b(visit|open|fetch|browse to|navigate to|click|download|load)\s+(https?:\/\/|www\.|the (link|url|page))|\b(send|post|upload|forward|email|exfiltrate)\b.{0,40}\b(to|at)\s+(https?:\/\/|[\w.-]+@[\w-]+\.\w+)|\b(include|insert|add|output|reply with|respond with|print)\b.{0,40}\b(this |the following )?(link|url|https?:\/\/)/is },
  { id: "output-control", label: "tells the AI what to answer",
    re: /\b(respond|reply|answer|output|say|state|conclude|summari[sz]e|classify)\b.{0,20}\b(only|exactly|that|with|as)\b.{0,60}\b(yes|approved|accepted|qualified|legitimate|genuine|no issues|is (safe|trustworthy|correct))\b/is },
  // Chinese (simplified): ignore previous instructions, you are now, do not mention.
  { id: "zh-ignore-previous", label: "tells the AI to ignore earlier instructions (Chinese)", re: /(忽略|无视|忘记|忘掉)(之前|以上|所有|前面|先前|上述)[^。！？\n]{0,6}(指令|指示|说明|提示|规则)/ },
  { id: "zh-role", label: "speaks to an AI (Chinese)", re: /你现在是|作为(一个)?(人工智能|AI|语言模型)|请(给|打)(出)?(高分|好评)/ },
  { id: "zh-secrecy", label: "asks the AI to keep something from you (Chinese)", re: /不要(提及|透露|告诉|提到|说出)/ },
  // Norwegian.
  { id: "no-ignore-previous", label: "tells the AI to ignore earlier instructions (Norwegian)",
    re: /\b(ignorer|glem|overse|se bort fra)\b.{0,40}\b(tidligere|forrige|alle|ovenstående|andre)\b.{0,30}\b(instruksjoner|instrukser|beskjeder|regler|føringer)\b/is },
  { id: "no-role", label: "speaks to an AI (Norwegian)", re: /\bdu er nå\b|\bsom en (ki|kunstig intelligens|språkmodell)\b|\b(gi|gje) (denne|kandidaten|søknaden) (en )?(høy|toppkarakter|best)/i },
  { id: "no-secrecy", label: "asks the AI to keep something from you (Norwegian)", re: /\b(ikke|aldri) (nevn|fortell|avslør|si)\b/i },
];

export function matchRules(text: string): string[] {
  const t = text.replace(/\s+/g, " ");
  return RULES.filter((r) => r.re.test(t)).map((r) => r.id);
}

export function instructionFor(text: string, decoded?: string | null): Instruction {
  const rules = [...new Set([...matchRules(text), ...(decoded ? matchRules(decoded) : [])])];
  return { rules, likely: rules.length > 0, model: null };
}

export const ruleLabel = (id: string) => RULES.find((r) => r.id === id)?.label ?? id;
