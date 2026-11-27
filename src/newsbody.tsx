// Untrusted provider text: rendered only as React text nodes (escaped). No HTML parsing, no dangerouslySetInnerHTML.
export const NewsBody = ({ text }: { text: string }) => <div className="nbody">{text.split(/\n+/).filter(Boolean).map((p, k) => <p key={k}>{p}</p>)}</div>;
