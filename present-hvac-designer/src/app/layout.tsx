import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PRESENT HVAC DESIGNER',
  description: "Présentations techniques CVC / Plomberie assistées par IA pour bureaux d'études.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
