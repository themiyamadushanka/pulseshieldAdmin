import Link from 'next/link';
import { ShieldPlus } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-8 flex flex-col items-center text-center gap-4">
        <span className="h-12 w-12 rounded-2xl bg-[#0071E3] text-white flex items-center justify-center shadow-lg shadow-blue-500/25">
          <ShieldPlus className="h-6 w-6" />
        </span>
        <h1 className="text-xl font-bold text-[#1D1D1F]">Page Not Found</h1>
        <Link
          href="/"
          className="h-10 px-6 inline-flex items-center justify-center text-sm font-semibold bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full shadow-lg shadow-blue-500/25 transition-all"
        >
          Return to Console
        </Link>
      </div>
    </main>
  );
}
