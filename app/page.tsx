import { PulseShieldClientRoot } from '@/components/PulseShieldClientRoot';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const googleMapsApiKey =
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    '';

  return <PulseShieldClientRoot googleMapsApiKey={googleMapsApiKey} />;
}
