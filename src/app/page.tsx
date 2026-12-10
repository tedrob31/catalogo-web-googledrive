import LandingClassic from '@/components/landing/LandingClassic';
import LandingMinimal from '@/components/landing/LandingMinimal';
import LandingNeko from '@/components/landing/LandingNeko';
import { getSystemSettings } from '@/lib/system-settings';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'c4talogo.com | Tu Catálogo Digital conectado a Google Drive',
  description:
    'Sincroniza tus fotos de Google Drive y crea un catálogo profesional para tus clientes con subdominio propio en minutos.',
};

export default async function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ landing?: string }>;
}) {
  const settings = await getSystemSettings();
  let active = settings.active_landing;

  // Vista previa local sin modificar Supabase ni producción:
  // http://localhost:3000/?landing=neko | minimal | classic
  if (process.env.NODE_ENV !== 'production') {
    const params = await searchParams;
    if (params?.landing === 'neko' || params?.landing === 'minimal' || params?.landing === 'classic') {
      active = params.landing;
    }
  }

  if (active === 'classic') {
    return <LandingClassic />;
  }

  if (active === 'neko') {
    return <LandingNeko />;
  }

  return <LandingMinimal />;
}
