import Link from "next/link";

export default function HomePage() {
  return (
    <main className="public-shell">
      <section className="hero-panel">
        <p className="eyebrow">The realm remembers</p>
        <h1>OTHMAR</h1>
        <p className="hero-copy">
          Enter an age of iron vows, buried gods and dangerous roads.
        </p>
        <div className="hero-actions">
          <Link className="button-primary" href="/register">Create account</Link>
          <Link className="button-secondary" href="/login">Enter the realm</Link>
        </div>
      </section>
    </main>
  );
}
