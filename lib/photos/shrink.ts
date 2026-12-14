const LONGEST_SIDE = 2000;

/**
 * A phone photo made small enough to send on mobile data. Redrawing it also
 * leaves out the place it was taken, which phones write into the file. A photo
 * this browser cannot read is sent as it is.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const pen = canvas.getContext("2d");
    if (!pen) return file;
    // A see-through picture would turn black as a JPEG.
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    return jpeg ? new File([jpeg], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
