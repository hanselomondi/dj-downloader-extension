/** Offer text to the user as a file download. */
export function saveTextFile(name: string, text: string, type = 'text/markdown'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Give the browser a moment to start the download before freeing the data.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
