import Link from "next/link";

export default function IntroPage() {
  return (
    <main className="intro-shell">
      <section className="intro-panel">
        <p className="intro-brand">Othmar</p>
        <p className="eyebrow">The Unremembered Kingdom</p>
        <h1>The silence has ended.</h1>
        <p className="intro-copy">
          One hundred years ago, names vanished from the chronicles and old songs lost their final words.
          Now ancient mechanisms stir in the deep ruins, and fragments of the forgotten past are surfacing.
        </p>
        <Link className="button-primary intro-cta" href="/character/create">
          Vytvoriť postavu
        </Link>
      </section>
    </main>
  );
}
