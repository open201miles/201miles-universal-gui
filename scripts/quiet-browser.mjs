// Playwright only. Chromium's media mute does not reliably silence system speech.
// Install before navigation, including in child frames and popup windows. Never
// call or cancel the user's real speech service, even when testing the fallback.
export function installSilentAudio() {
  const calls = {speech: 0, media: 0};
  const synth = Object.freeze({
    speak() { calls.speech++; },
    cancel() {},
    getVoices() { return []; },
  });
  const play = async () => { calls.media++; };
  Object.defineProperties(window, {
    speechSynthesis: {value: synth},
    SpeechSynthesisUtterance: {value: class { constructor(text) { this.text = text; } }},
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {value: play});
  Object.defineProperty(window, '__testAudio', {
    value: () => ({...calls, silent: window.speechSynthesis === synth && HTMLMediaElement.prototype.play === play}),
  });
}

export async function silenceBrowser(context) {
  await context.addInitScript(installSilentAudio);
  // A test can supply synthetic bytes with page.route(). Without that fixture,
  // keep synthesis and summon requests off the host, including during walkthroughs.
  await context.route(/\/api\/(?:voice\/tts|talk\/summon)\/?(?:[?#].*)?$/, route =>
    route.fulfill({status: 503, json: {detail: 'Audio disabled during automated checks'}}));
}
