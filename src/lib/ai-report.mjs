// The Microsoft Store requires a way to report AI answers (policy 11.16). Nothing is sent from here:
// the desktop app opens no external links, and the privacy notice promises that chats stay on the device.
import {pair, plain, workspaceEnglish, writeCopy} from './workspace-copy.mjs';

export function mountAiReport(dialog) {
  const text = dialog.querySelector('[data-report-text]');
  const status = dialog.querySelector('[data-report-status]');
  dialog.querySelector('[data-report-copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      writeCopy(status, 'Kopiert.');
    } catch {
      text.select();
      writeCopy(status, 'Der Text ist markiert. Kopiere ihn mit Strg+C.');
    }
  });
  return answer => {
    // Choose the template once. Never rewrite an open draft or the supplied answer.
    const en = workspaceEnglish();
    const question = plain(pair('Meldung zu einer KI-Antwort in mile201', 'Report an AI response in mile201', en)) + '\n\n'
      + plain(pair('Was ist daran unpassend?', 'What was inappropriate?', en)) + '\n';
    text.value = question + '\n\n' + plain(pair('Antwort des Modells:', 'Model response:', en)) + '\n' + answer;
    status.textContent = '';
    dialog.showModal();
    text.setSelectionRange(question.length, question.length);
    text.scrollTop = 0;
  };
}

// mile201 appends each agent run to the task description under "--- <agent> · <time> UTC ---".
// The text above the first run is the user's own, and a blocked run holds no model text.
export function agentAnswers(description) {
  return description.split(/^(?=--- .+ · \d{4}-\d\d-\d\d \d\d:\d\d UTC ---$)/m)
    .filter(block => /^--- .+ UTC ---\r?\n(?!Blockiert: )/.test(block))
    .join('').trim();
}
