import { ClerkProvider } from "@clerk/nextjs";
import SiteHeader from "../components/SiteHeader";
import { getViewer } from "../lib/roles";
import "./globals.css";

export const metadata = {
  title: { default: "Runtime Terrors | Savings onboarding", template: "%s | Runtime Terrors" },
  description: "A customer onboarding and KYC review prototype using synthetic documents.",
};

export default async function RootLayout({ children }) {
  const viewer = await getViewer();
  const shell = <>
    <a className="skipLink" href="#main">Skip to content</a>
    <SiteHeader viewer={viewer} />
    <main id="main" className="shell">{children}</main>
    <footer className="shell footer">Prototype · Use synthetic records and sample documents only.</footer>
  </>;
  return <html lang="en">
    <body>{viewer.mode === "clerk" ? <ClerkProvider signInUrl="/sign-in" signInFallbackRedirectUrl="/customer"
      signUpFallbackRedirectUrl="/customer" afterSignOutUrl="/"
      appearance={{ variables: { colorPrimary: "#145c49", borderRadius: "0.5rem" } }}>
      {shell}
    </ClerkProvider> : shell}</body>
  </html>;
}
