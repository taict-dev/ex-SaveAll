import { sanitizeFilename } from "../../src/core/media-resolver";

async function seek(video: HTMLVideoElement, time: number) {
  if (!Number.isFinite(video.duration) || time < 0 || time >= video.duration)
    throw Error("Invalid time");
  if (video.currentTime === time && video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      video.onseeked = null;
      reject(Error("Seek timed out"));
    }, 8000);
    video.onseeked = () => {
      clearTimeout(timer);
      video.onseeked = null;
      resolve();
    };
    video.currentTime = time;
  });
}

async function picture(
  source: HTMLVideoElement | HTMLImageElement,
  format: string,
  start: number,
  end: number,
) {
  const video = source instanceof HTMLVideoElement;
  const width = video ? source.videoWidth : source.naturalWidth;
  const height = video ? source.videoHeight : source.naturalHeight;
  if (!width || !height || width * height > 40000000)
    throw Error("Unsupported image size");
  const ratio =
    format === "gif" ? Math.min(1, 640 / Math.max(width, height)) : 1;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width * ratio)),
    Math.max(1, Math.round(height * ratio)),
  );
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const draw = () => ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const pixels = () => ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (video) {
    source.pause();
    await seek(source, start);
    if (format === "gif") {
      if (end <= start || end - start > 10 || end > source.duration)
        throw Error("Choose up to 10 seconds");
      const { GIFEncoder, applyPalette, quantize } = await import("gifenc");
      const gif = GIFEncoder();
      for (let i = 0; i < (end - start) * 10; i++) {
        await seek(source, start + i / 10);
        draw();
        const { data } = pixels();
        const palette = quantize(data, 256);
        gif.writeFrame(
          applyPalette(data, palette),
          canvas.width,
          canvas.height,
          { palette, delay: 100 },
        );
      }
      gif.finish();
      return new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
    }
  }
  draw();
  if (format === "avif") {
    const encode = (await import("@jsquash/avif/encode.js")).default;
    return new Blob([await encode(pixels(), { speed: 7 })], {
      type: "image/avif",
    });
  }
  return canvas.convertToBlob({
    type: format === "jpg" ? "image/jpeg" : "image/" + format,
    quality: 0.93,
  });
}

async function convert(file: File, format: string, note: HTMLElement) {
  const {
    Input,
    ALL_FORMATS,
    BlobSource,
    Output,
    BufferTarget,
    Mp4OutputFormat,
    Conversion,
  } = await import("mediabunny");
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  try {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const audioOnly = format === "m4a";
    if (audioOnly && !(await input.getPrimaryAudioTrack()))
      throw Error("No audio track");
    if (!audioOnly && !(await input.getPrimaryVideoTrack()))
      throw Error("No video track");
    const job = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: audioOnly ? { discard: true } : { codec: "avc" },
      audio: { codec: "aac" },
    });
    if (
      !job.isValid ||
      job.discardedTracks.some((t) => !(audioOnly && t.track.type === "video"))
    )
      throw Error("Unsupported codec");
    job.onProgress = (p) => (note.textContent = Math.round(p * 100) + "%");
    await job.execute();
    return new Blob([target.buffer!], {
      type: audioOnly ? "audio/mp4" : "video/mp4",
    });
  } finally {
    input.dispose();
  }
}

export function localTools(root: HTMLElement, note: HTMLElement) {
  root.innerHTML = `<input type="file" accept="image/*,audio/*,video/*"><img hidden alt=""><video controls hidden></video>
  <label hidden>Start (s) <input type="number" value="0" min="0" step="0.1"></label>
  <label hidden>End (s) <input type="number" value="3" min="0" step="0.1"></label>
  <select aria-label="Output"></select><button id="convert" disabled>Export</button>`;
  const [picker, start, end] = root.querySelectorAll("input");
  const video = root.querySelector("video")!;
  const image = root.querySelector("img")!;
  const format = root.querySelector("select")!;
  const button = root.querySelector("button")!;
  let url = "";
  format.onchange = () => {
    start.parentElement!.hidden =
      video.hidden || ["mp4", "m4a"].includes(format.value);
    end.parentElement!.hidden = format.value !== "gif";
  };
  picker.onchange = () => {
    video.pause();
    URL.revokeObjectURL(url);
    image.hidden = video.hidden = button.disabled = true;
    const file = picker.files?.[0];
    if (!file) return;
    url = URL.createObjectURL(file);
    const photo = file.type.startsWith("image/");
    const audio = file.type.startsWith("audio/");
    const source = photo ? image : video;
    source.hidden = false;
    source.src = url;
    start.value = "0";
    video.onloadedmetadata = () =>
      (end.value = String(Math.min(video.duration, 3)));
    const frames = ["png", "jpg", "webp", "avif"];
    format.replaceChildren(
      ...(photo
        ? frames
        : audio
          ? ["m4a"]
          : ["mp4", "m4a", "gif", ...frames]
      ).map((f) => new Option(f.toUpperCase(), f)),
    );
    format.dispatchEvent(new Event("change"));
    button.disabled = false;
  };
  button.onclick = async () => {
    const file = picker.files?.[0];
    if (!file) return;
    picker.disabled = button.disabled = format.disabled = true;
    video.controls = false;
    let output = "";
    try {
      note.textContent = "…";
      const ext = format.value;
      const blob = ["mp4", "m4a"].includes(ext)
        ? await convert(file, ext, note)
        : await picture(
            video.hidden ? image : video,
            ext,
            +start.value,
            +end.value,
          );
      output = URL.createObjectURL(blob);
      const filename = sanitizeFilename(
        file.name.replace(/\.[^.]+$/, "") + "." + ext,
      );
      await chrome.downloads.download({ url: output, filename, saveAs: false });
      note.textContent = filename;
    } catch (e) {
      note.textContent = String(e);
    } finally {
      if (output) setTimeout(() => URL.revokeObjectURL(output), 60000);
      video.controls = true;
      picker.disabled = button.disabled = format.disabled = false;
    }
  };
}
