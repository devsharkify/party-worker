/** Browser only: saves a file from our own storage under a readable name. */
export async function downloadFile(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The file could not be downloaded.");
  const objectUrl = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start reading the file before letting it go.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

/** Browser only: opens the phone's share sheet with the file itself. False when the browser cannot. */
export async function shareFile(url: string, filename: string, text: string): Promise<boolean> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The file could not be downloaded.");
  const blob = await res.blob();
  const file = new File([blob], filename, { type: blob.type });
  if (typeof navigator.share !== "function" || !navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], text });
  } catch (e) {
    // A long download uses up the tap that sharing needs, so save the file instead.
    if ((e as Error).name === "NotAllowedError") return false;
    throw e;
  }
  return true;
}
