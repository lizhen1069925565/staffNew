import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="h-full overflow-y-auto scrollbar-thin bg-background">
      <div className="doc-prose max-w-3xl mx-auto px-12 py-10">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </div>
    </div>
  );
}