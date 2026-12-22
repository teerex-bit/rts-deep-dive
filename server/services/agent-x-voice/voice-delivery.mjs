// Isolated draft. The application still owns auth, session/revision, source,
// provider billing and consent. This contains no provider/network calls.
export function createVoiceDelivery({turnId, text, chunks}) {
  if (typeof turnId !== 'string' || !turnId || typeof text !== 'string' || !text.trim() ||
      !Array.isArray(chunks) || chunks.length === 0 ||
      chunks.some(chunk => typeof chunk !== 'string' || !chunk.length) ||
      chunks.join('') !== text) throw new Error('Invalid authored voice delivery');
  const source = Object.freeze([...chunks]);
  let delivered = 0;
  let state = 'playing';
  return Object.freeze({
    nextChunk() {
      if (state !== 'playing') return null;
      return {turnId, index: delivered, text: source[delivered]};
    },
    // One bounded lookahead; reading it does not advance delivery.
    lookAhead() {
      if (state !== 'playing' || delivered + 1 >= source.length) return null;
      return {turnId,index:delivered+1,text:source[delivered+1]};
    },
    hasNext(index) {
      return state === 'playing' && Number.isInteger(index) && index >= delivered && index + 1 < source.length;
    },
    acknowledge(event) {
      if (state !== 'playing' || event?.turnId !== turnId ||
          !Number.isInteger(event?.index) || event.index !== delivered) return false;
      delivered++;
      if (delivered === source.length) state = 'complete';
      return true;
    },
    interrupt() {
      if (state === 'playing') state = 'interrupted';
    },
    getResult() {
      return {
        turnId, state, acknowledgedChunks: delivered,
        deliveredText: source.slice(0, delivered).join(''),
        undeliveredText: source.slice(delivered).join('')
      };
    }
  });
}
