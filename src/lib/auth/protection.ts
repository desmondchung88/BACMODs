type Verdict = { isBot: boolean; isHuman: boolean; bypassed: boolean };

// A missing or inconclusive hosted verdict cannot authorise an attempt.
export async function botCheck(verify: () => Promise<Verdict>) {
  try {
    const result = await verify();
    if (result.isBot) return "blocked";
    return result.isBot === false && result.isHuman && !result.bypassed ? "allowed" : "unavailable";
  } catch {
    return "unavailable";
  }
}
