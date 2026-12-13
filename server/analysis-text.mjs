// Automatic analysis only. Keep the original session and local evidence
// intact. Mask before clipping so a length limit cannot split a credential.
export function analysisText(value) {
  return String(value ?? "")
    .replace(/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g, "[…]")
    .replace(/(\b(?:Bearer|Basic)[ \t]+)[\w.+/=_~-]+/gi, "$1[…]")
    .replace(/(--(?:api[-_]?key|(?:access[-_]?|refresh[-_]?)?token|password|client[-_]?secret)(?:[ \t]*=[ \t]*|[ \t]+))(?:"(?:\\.|[^"\\\n])*(?:"|$)|'(?:\\.|[^'\\\n])*(?:'|$)|[^\s;]+)/gim, "$1[…]")
    .replace(/((?<![\w-])(?:[a-z0-9]+[_-])*(?:api[_-]?key|(?:access|refresh|auth|id)?token|password|passwd|(?:client)?secret|access[_-]?key|authorization)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\\n])*(?:"|\\?$)|'(?:\\.|[^'\\\n])*(?:'|\\?$)|[^\s,;&}"']+)/gim, "$1[…]")
    .replace(/(https?:\/\/)[^/:\s@]+:[^/\s@]+@/gi, "$1[…]@")
    .replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[a-zA-Z0-9]{12,}|github_pat_[\w]{12,}|xox[baprs]-[\w-]{12,})/g, "[…]");
}
