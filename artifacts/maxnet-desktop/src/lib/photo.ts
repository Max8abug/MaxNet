/** The largest picture that the site accepts. Photos from phones are often larger. */
export const IMAGE_LIMIT = 3 * 1024 * 1024;

/** The picture itself if it fits, otherwise a smaller copy. An animation would stop moving, so those stay as they are. */
export async function fitPhoto(file: File, limit = IMAGE_LIMIT): Promise<File> {
  if (file.size <= limit || file.type === "image/gif") return file;
  const picture = await createImageBitmap(file);
  try {
    for (const [longest, quality] of [[2560, 0.88], [2048, 0.8], [1280, 0.75]] as const) {
      const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.width * scale));
      canvas.height = Math.max(1, Math.round(picture.height * scale));
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#fff"; // a JPEG can't be see-through
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
      if (made && made.size <= limit) return new File([made], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
    }
  } finally { picture.close(); }
  return file;
}
