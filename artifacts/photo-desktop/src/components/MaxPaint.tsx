export function MaxPaint() {
  const editorUrl = `${import.meta.env.BASE_URL}maxpaint/index.html`;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[#c0c0c0]">
      <iframe
        title="MaxPaint image editor"
        src={editorUrl}
        className="min-h-0 flex-1 border-0 bg-[#c0c0c0]"
        sandbox="allow-scripts allow-forms allow-downloads allow-modals allow-pointer-lock"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
