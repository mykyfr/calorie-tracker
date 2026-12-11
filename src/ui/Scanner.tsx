/**
 * Barcode scanner using the phone camera.
 *
 * Chrome on Android has a built-in barcode reader (BarcodeDetector). Firefox and some
 * other browsers don't, so for them a reader compiled to WebAssembly (ZXing, the same
 * engine many scanning apps use) is loaded instead. It's bundled with the app, so it works
 * offline and nothing is fetched from anywhere else. It's only loaded when needed.
 *
 * A code must be read twice in a row before it's accepted, which filters out misreads.
 * You can always type the number instead.
 */
import { useEffect, useRef, useState } from 'preact/hooks';

// Minimal typings: BarcodeDetector isn't in TypeScript's standard DOM types yet.
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(source: HTMLVideoElement): Promise<DetectedBarcode[]> }
interface BarcodeDetectorCtor {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

const WANTED = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

/** The browser's own reader if it can read food barcodes, otherwise the bundled one. */
async function getDetector(): Promise<BarcodeDetectorLike | undefined> {
  const Native = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = WANTED.filter((f) => supported.includes(f));
      if (formats.length > 0) return new Native({ formats });
    } catch {
      /* fall through to the bundled reader */
    }
  }
  try {
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
      fireImmediately: true,
    });
    return new BarcodeDetector({ formats: WANTED as never }) as BarcodeDetectorLike;
  } catch {
    return undefined;
  }
}

type Status = 'starting' | 'scanning' | 'unsupported' | 'denied' | 'error';

export function Scanner(props: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>('starting');
  const [torch, setTorch] = useState<{ available: boolean; on: boolean }>({ available: false, on: false });
  const [manual, setManual] = useState('');
  const trackRef = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      return;
    }
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;

    (async () => {
      try {
        const detector = await getDetector();
        if (stopped) return;
        if (!detector) return setStatus('unsupported');
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const track = stream.getVideoTracks()[0]!;
        trackRef.current = track;
        const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
        setTorch({ available: !!caps.torch, on: false });
        video.current!.srcObject = stream;
        await video.current!.play();
        setStatus('scanning');

        let last = '';
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video.current!);
            const code = codes[0]?.rawValue;
            if (code && code === last) {
              stopped = true;
              navigator.vibrate?.(60);
              stream?.getTracks().forEach((t) => t.stop());
              props.onCode(code);
              return;
            }
            last = code ?? '';
          } catch {
            /* a frame that couldn't be read: try the next one */
          }
          timer = setTimeout(tick, 120);
        };
        tick();
      } catch (e) {
        const name = (e as Error).name;
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error');
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleTorch() {
    const on = !torch.on;
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorch({ ...torch, on });
    } catch {
      setTorch({ available: false, on: false });
    }
  }

  const digits = manual.replace(/\D/g, '');

  return (
    <div class="scanner">
      <div class="scanner-view">
        <video ref={video} playsInline muted />
        {status === 'scanning' && <div class="scanner-frame" aria-hidden="true" />}
        <div class="scanner-msg">
          {status === 'starting' && 'Starting camera…'}
          {status === 'scanning' && 'Point the camera at the barcode'}
          {status === 'unsupported' && "This browser can't scan barcodes. Type the number below instead."}
          {status === 'denied' && "Camera permission was refused. Allow the camera in your browser's site settings, or type the number below."}
          {status === 'error' && "Couldn't start the camera. Type the number below instead."}
        </div>
      </div>
      <div class="btn-row scanner-controls">
        {torch.available && <button class="btn small" onClick={toggleTorch}>{torch.on ? 'Torch off' : 'Torch on'}</button>}
        <button class="btn small ghost" onClick={props.onClose}>Close</button>
      </div>
      <form class="field-row" onSubmit={(e) => { e.preventDefault(); if (digits.length >= 8) props.onCode(digits); }}>
        <input type="text" inputMode="numeric" placeholder="Or type the barcode number" value={manual} aria-label="Barcode number"
          onInput={(e) => setManual((e.target as HTMLInputElement).value)} />
        <button class="btn small" type="submit" disabled={digits.length < 8}>Look up</button>
      </form>
    </div>
  );
}
