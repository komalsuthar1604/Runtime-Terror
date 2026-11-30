import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { roleLabels } from "../lib/roles";
import StaffSignOut from "./StaffSignOut";

function navLinks(viewer) {
  if (viewer.mode !== "clerk") {
    return [["/customer", "My applications"], ["/apply", "New application"], ["/staff", "Staff login (demo)"]];
  }
  if (!viewer.signedIn) return [["/sign-in", "Customer sign in"], ["/staff/sign-in", "Staff sign in"]];
  if (viewer.role === "staff") return [["/staff", "Review queue"]];
  return [["/customer", "My applications"], ["/apply", "New application"]];
}

export default function SiteHeader({ viewer }) {
  const signedIn = viewer.mode === "clerk" && viewer.signedIn;
  return <header className="siteHeader">
    <nav className="shell headerInner" aria-label="Main navigation">
      <Link className="brand" href="/"><span className="brandMark" aria-hidden="true">RT</span> Runtime Terrors</Link>
      <div className="headerLinks">
        {navLinks(viewer).map(([href, label]) => <Link key={href} className="navLink" href={href}>{label}</Link>)}
        {signedIn && <span className="viewer">
          <span className="viewerName">{viewer.name}</span>
          <span className="tag">{roleLabels[viewer.role]}</span>
        </span>}
        {signedIn && <Suspense><UserButton /></Suspense>}
        {signedIn && viewer.role === "staff" && <StaffSignOut />}
        {viewer.mode === "demo" && <span className="tag">Demo mode (simulated sign-in)</span>}
      </div>
    </nav>
  </header>;
}
