import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface Props {
  wasmBinary: Uint8Array;
  onClose: () => void;
  titleIcon?: React.ReactNode;
}

export const RaylibCanvasModal: React.FC<Props> = ({ wasmBinary, onClose, titleIcon }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!ctx) return;

    // Host bridge placeholder: instantiates compiled Raylib Wasm module bound to #raylib-canvas
    let cancelled = false;
    (async () => {
      try {
        const mod = await WebAssembly.compile(wasmBinary);
        if (cancelled) return;
        // Connect your raylibHostBridge imports here for full WebGL2 draw calls
        console.log('Raylib Wasm module compiled:', mod);
      } catch (err) {
        console.error('Raylib instantiation error:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [wasmBinary]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#15161e]/95 backdrop-blur-sm">
      <div className="flex h-12 items-center justify-between border-b border-[#292e42] bg-[#16161e] px-4">
        <div className="flex items-center gap-2 font-mono text-sm font-bold text-[#c0caf5]">
          {titleIcon}
          <span>Raylib WebGL Runner (60 FPS)</span>
        </div>
        <button
          onClick={onClose}
          className="rounded bg-[#f7768e] p-1.5 text-[#15161e] hover:brightness-110"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-1 items-center justify-center p-4">
        <canvas
          id="raylib-canvas"
          ref={canvasRef}
          width={800}
          height={450}
          className="max-h-full max-w-full rounded border border-[#292e42] bg-black shadow-2xl"
        />
      </div>
    </div>
  );
};
