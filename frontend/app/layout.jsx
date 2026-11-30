import { ClerkProvider, Show, UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { customerAuthMode } from "../lib/customer-auth";
import "./globals.css";

export const metadata = {
  title: { default: "Runtime Terrors | Savings onboarding", template: "%s | Runtime Terrors" },
  description: "A customer onboarding and KYC review prototype using synthetic documents.",
};

export default function RootLayout({ children }) {
  const clerkEnabled = customerAuthMode() === "clerk";
  const shell = <>
      <a className="skipLink" href="#main">Skip to content</a>
      <header className="siteHeader">
        <nav className="shell headerInner" aria-label="Main navigation">
          <Link className="brand" href="/"><span className="brandMark" aria-hidden="true">RT</span> Runtime Terrors</Link>
          <div className="headerLinks">
            {clerkEnabled ? <Suspense>
              <Show when="signed-out"><Link className="navLink" href="/sign-in">Customer sign in</Link></Show>
              <Show when="signed-in"><UserButton /></Show>
            </Suspense> : <Link className="navLink" href="/sign-in">Customer sign in</Link>}
            <Link className="navLink" href="/staff">Staff login</Link>
          </div>
        </nav>
      </header>
      <main id="main" className="shell">{children}</main>
      <footer className="shell footer">Prototype · Use synthetic records and sample documents only.</footer>
  </>;
  return <html lang="en">
    <body>{clerkEnabled ? <ClerkProvider signInUrl="/sign-in" signInFallbackRedirectUrl="/apply"
      signUpFallbackRedirectUrl="/apply" afterSignOutUrl="/"
      appearance={{ variables: { colorPrimary: "#145c49", borderRadius: "0.5rem" } }}>
      {shell}
    </ClerkProvider> : shell}</body>
  </html>;
}

