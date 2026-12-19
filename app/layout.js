import "./globals.css";

export const metadata = {
  title: "Voyages en famille",
  description: "Organisez vos voyages en famille",
  manifest: "/manifest.json",
};

export const viewport = {
  themeColor: "#f59e0b",
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
