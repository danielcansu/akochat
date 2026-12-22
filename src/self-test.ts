import davey from '@snazzah/davey';
import OpusScript from 'opusscript';

/** Kontrollerar att de delar som inte är ren JavaScript fungerar i den färdigbyggda appen. */
export function selfTest(): string {
  const keyPackage = new davey.DAVESession(1, '123456789012345678', '223456789012345678').getSerializedKeyPackage();
  if (keyPackage.length === 0) throw new Error('Krypteringen gav inget svar.');
  const opus = new OpusScript(16000, 1);
  const pcm = opus.decode(opus.encode(Buffer.alloc(640), 320));
  if (pcm.length !== 640) throw new Error(`Ljudavkodningen gav ${pcm.length} byte.`);
  return `davey ${keyPackage.length} byte, opus ${pcm.length} byte`;
}
