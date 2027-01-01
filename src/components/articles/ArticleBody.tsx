import { Fragment, useMemo } from 'react';
import { parseArticle, type Block, type Inline } from '@/lib/article';
import { sized } from '@/lib/images';

const Text = ({ parts }: { parts: Inline[] }) => (
  <>
    {parts.map((part, index) => {
      switch (part.kind) {
        case 'text': return <Fragment key={index}>{part.text}</Fragment>;
        case 'code': return <code key={index} className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[0.88em]">{part.text}</code>;
        case 'bold': return <strong key={index} className="font-semibold text-white"><Text parts={part.children} /></strong>;
        case 'italic': return <em key={index}><Text parts={part.children} /></em>;
        case 'strike': return <s key={index}><Text parts={part.children} /></s>;
        case 'link': return <a key={index} href={part.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="break-words text-lune-300 underline decoration-lune-400/40 underline-offset-4 hover:decoration-lune-300"><Text parts={part.children} /></a>;
      }
    })}
  </>
);

const Lines = ({ lines }: { lines: Inline[][] }) => <>{lines.map((line, index) => <Fragment key={index}>{index > 0 && <br />}<Text parts={line} /></Fragment>)}</>;

const Piece = ({ block }: { block: Block }) => {
  switch (block.kind) {
    case 'heading': return block.level === 2
      ? <h2 className="pt-5 font-display text-2xl font-bold leading-tight text-white sm:text-[1.75rem]"><Text parts={block.content} /></h2>
      : <h3 className="pt-3 font-display text-xl font-semibold leading-snug text-white"><Text parts={block.content} /></h3>;
    case 'paragraph': return <p><Lines lines={block.lines} /></p>;
    case 'quote': return <blockquote className="border-l-[3px] border-lune-400 pl-5 text-[1.1em] italic text-white/75"><Lines lines={block.lines} /></blockquote>;
    case 'list': {
      const items = block.items.map((item, index) => <li key={index} className="pl-1.5"><Text parts={item} /></li>);
      return block.ordered
        ? <ol start={block.start} className="list-decimal space-y-2 pl-6 marker:text-lune-300">{items}</ol>
        : <ul className="list-disc space-y-2 pl-6 marker:text-lune-300">{items}</ul>;
    }
    case 'code': return <pre className="custom-scrollbar overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.05] p-4 font-mono text-sm leading-relaxed"><code>{block.text}</code></pre>;
    case 'image': return (
      <figure className="py-2">
        <img src={sized(block.src, 1280)} alt={block.caption} loading="lazy" className="mx-auto max-h-[80vh] rounded-3xl border border-white/10" />
        {block.caption && <figcaption className="mt-2.5 text-center text-sm text-white/50">{block.caption}</figcaption>}
      </figure>
    );
    case 'divider': return <hr className="mx-auto my-4 w-24 border-white/20" />;
  }
};

/** An article's text, drawn from parsed data. Never HTML from the writer. */
const ArticleBody = ({ body }: { body: string }) => {
  const blocks = useMemo(() => parseArticle(body), [body]);
  return <div className="selectable space-y-5 break-words text-[1.0625rem] leading-[1.75] text-white/90 sm:text-lg sm:leading-[1.8]">{blocks.map((block, index) => <Piece key={index} block={block} />)}</div>;
};

export default ArticleBody;
