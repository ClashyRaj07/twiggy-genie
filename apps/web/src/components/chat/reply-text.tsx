// Genie's reply as plain text with line breaks, rendering **bold**, which models write even when asked not to.
export function ReplyText({ text }: { text: string }) {
  // Each non-empty piece starts at a different offset, which makes a stable, unique key.
  let offset = 0;
  const parts = text
    .split(/(\*\*[^*\n]+\*\*)/g)
    .filter((part) => part !== "")
    .map((part) => {
      const key = `part-${offset}`;
      offset += part.length;
      return part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={key}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={key}>{part}</span>
      );
    });
  return <p className="max-w-[90%] whitespace-pre-wrap leading-relaxed">{parts}</p>;
}
