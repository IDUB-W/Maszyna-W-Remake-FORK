import type { TextContentProps } from '@/Components/AiChat/Types/Props';
import { Fragment } from 'react';
import CodeBlock from './CodeBlock';

const INLINE_PATTERN = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;

const InlineMessage = ({ text }: TextContentProps) =>
  text.split(INLINE_PATTERN).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={index} className="inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }

    return <Fragment key="{index}">{part}</Fragment>;
  });

const MessageContent = ({ text }: TextContentProps) => {
  const parts = [];
  const codeBlockPattern = /```([^\n`]*)?\r?\n([\s\S]*?)```/g;

  let offset = 0;

  for (const match of text.matchAll(codeBlockPattern)) {
    const blockStart = match.index;
    const language = (match[1] || '').trim();
    const code = match[2];

    if (blockStart > offset) {
      const precedingText = text.slice(offset, blockStart);
      parts.push(<InlineMessage key={`text-${offset}`} text={precedingText} />);
    }

    parts.push(<CodeBlock key={`code-${blockStart}`} language={language} code={code} />);
    offset = blockStart + match[0].length;
  }

  if (offset < text.length) {
    const remainingText = text.slice(offset);
    parts.push(<InlineMessage key={`text-${offset}`} text={remainingText} />);
  }

  return <div className="messageHtml">{parts}</div>;
};

export default MessageContent;