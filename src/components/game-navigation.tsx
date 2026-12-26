"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { gameNavigation } from "@/components/navigation";

const navigationIcons: Record<(typeof gameNavigation)[number]["href"], ReactNode> = {
  "/dashboard": (
    <>
      <path d="m3 10 9-7 9 7" />
      <path d="M5 9v11h14V9M9 20v-6h6v6" />
    </>
  ),
  "/character": (
    <>
      <circle cx="12" cy="7" r="3.5" />
      <path d="M5 21c.4-4.1 2.8-6.2 7-6.2s6.6 2.1 7 6.2" />
    </>
  ),
  "/inventory": (
    <>
      <path d="M4 8h16l1 13H3L4 8Z" />
      <path d="M8 8V6a4 4 0 0 1 8 0v2M9 12v2m6-2v2" />
    </>
  ),
  "/equipment": (
    <>
      <path d="M12 3 20 6v5c0 5.1-3.1 8.3-8 10-4.9-1.7-8-4.9-8-10V6l8-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  "/shop": (
    <>
      <path d="M4 10v10h16V10M3 10l2-6h14l2 6" />
      <path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 20v-5h6v5" />
    </>
  ),
  "/world": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.5 9h6l2 3 3-1 2 4-2 5M12 3v4l3 2 4-1" />
    </>
  ),
  "/expeditions": (
    <>
      <path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" />
      <path d="m3 7 2-2m16 2-2-2" />
    </>
  ),
  "/bosses": (
    <>
      <path d="M12 3 15 8l6 1-4.5 4.5 1 6.5-5.5-3-5.5 3 1-6.5L3 9l6-1 3-5Z" />
      <path d="M9 11h.01M15 11h.01M9 15h6" />
    </>
  ),
  "/quests": (
    <>
      <path d="M6 4h12v17H6zM9 8h6M9 12h6M9 16h4" />
      <path d="M9 4V3h6v1" />
    </>
  ),
  "/journal": (
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z" />
      <path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20M8 7h8M8 10h8" />
    </>
  ),
};

function isNavigationItemActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function GameNavigation() {
  const pathname = usePathname();

  return (
    <nav className="game-navigation" aria-label="Game navigation">
      <ul className="game-nav-list">
        {gameNavigation.map((item) => {
          const active = isNavigationItemActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className="game-nav-link"
                aria-current={active ? "page" : undefined}
              >
                <svg
                  className="game-nav-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {navigationIcons[item.href]}
                </svg>
                <span className="game-nav-label">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
