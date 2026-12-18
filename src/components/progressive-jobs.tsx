"use client";
import { Button } from "@/components/ui/button";
import { Children, useEffect, useRef, useState, type ReactNode } from "react";

export function ProgressiveJobs({ children }: { children: ReactNode }) {
  const cards = Children.toArray(children);
  const [count, setCount] = useState(6);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setCount(value => Math.min(value + 6, cards.length));
    }, { rootMargin: "300px" });
    const node = sentinel.current;
    if (node && count < cards.length) observer.observe(node);
    return () => observer.disconnect();
  }, [count, cards.length]);
  return <><ul className="job-board-cards">{cards.slice(0, count)}</ul>
    {count < cards.length && <div ref={sentinel} className="job-load-more"><Button type="button" className="button secondary" onClick={() => setCount(value => Math.min(value + 6, cards.length))}>Load more jobs</Button></div>}
    <p className="job-board-excerpt" role="status">Showing {Math.min(count, cards.length)} of {cards.length} jobs</p></>;
}
