import { useEffect, useRef, useState } from "react";

// Four brightness steps, the darkest matching the terminal's background.
const SHADES = [[20, 11, 0], [104, 66, 0], [184, 120, 0], [255, 184, 28]];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Shows any picture the way an amber screen would: four shades, dithered, big pixels. */
export function MonoPicture({ src, width, height, label }: { src: string | null; width: number; height: number; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    setShown(null);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (!src) return;
    let current = true;
    const image = new Image();
    image.onload = () => {
      if (!current) return;
      const scale = Math.max(width / image.width, height / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
      try {
        const pixels = ctx.getImageData(0, 0, width, height);
        const { data } = pixels;
        const light = new Float32Array(width * height);
        for (let i = 0; i < light.length; i++) light[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
        // Stretch dull pictures over the full range so faces stay readable.
        const sorted = Float32Array.from(light).sort();
        const low = sorted[Math.floor(sorted.length * 0.02)];
        const range = sorted[Math.floor(sorted.length * 0.98)] - low;
        for (let i = 0; i < light.length; i++) {
          const value = range > 24 ? (light[i] - low) / range : light[i] / 255;
          const step = (BAYER[(Math.floor(i / width) % 4) * 4 + (i % width) % 4] + 0.5) / 16;
          const shade = SHADES[Math.max(0, Math.min(3, Math.floor(value * 3 + step)))];
          data.set([shade[0], shade[1], shade[2], 255], i * 4);
        }
        ctx.putImageData(pixels, 0, 0);
        setShown(src);
      } catch {
        ctx.clearRect(0, 0, width, height); // never show a picture we could not turn amber
      }
    };
    image.src = src;
    return () => { current = false; };
  }, [src, width, height]);

  return (
    <div className="at-picture" style={{ width: width * 2, aspectRatio: `${width} / ${height}` }}>
      <canvas ref={canvasRef} width={width} height={height} role="img" aria-label={src ? label : `${label}: none`} />
      {shown !== src || !src ? <span aria-hidden="true">{src ? "READING..." : "NO PICTURE"}</span> : null}
    </div>
  );
}
