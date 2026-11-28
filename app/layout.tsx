import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PulseShield ER — 1990 Suwa Seriya & Hospital Dispatch Console',
  description:
    'Public Hospital & 1990 Suwa Seriya Emergency Dispatch Console for real-time crash telemetry, ambulance dispatch, and ER trauma bay coordination.',
  openGraph: {
    title: 'PulseShield ER — 1990 Suwa Seriya & Hospital Dispatch Console',
    description:
      'Public Hospital & 1990 Suwa Seriya Emergency Dispatch Console for real-time crash telemetry, ambulance dispatch, and ER trauma bay coordination.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PulseShield ER — 1990 Suwa Seriya & Hospital Dispatch Console',
    description:
      'Public Hospital & 1990 Suwa Seriya Emergency Dispatch Console for real-time crash telemetry, ambulance dispatch, and ER trauma bay coordination.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F5F5F7] font-[-apple-system,BlinkMacSystemFont,'SF_Pro_Display','SF_Pro_Text','Inter',sans-serif] antialiased text-[#1D1D1F] tracking-tight selection:bg-[#0071E3]/15 selection:text-[#0071E3]"
      >
        {children}
      </body>
    </html>
  );
}
