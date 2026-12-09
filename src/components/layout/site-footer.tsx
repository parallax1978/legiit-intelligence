import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="research-footer">
      <div className="research-shell research-footer-inner">
        <p>&copy; {new Date().getFullYear()} Legiit Intelligence</p>
        <nav aria-label="Footer navigation">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
