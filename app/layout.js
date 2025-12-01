// app/layout.js
import "./globals.css";

export const metadata = {
  title: "Burn It Down (BND)",
  description: "Burn It Down – hyper-deflationary token on Monad.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
