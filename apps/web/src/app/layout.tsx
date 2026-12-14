import './globals.css';
import { Providers } from '../components/providers';
import { getServerPublicRuntimeConfig } from '../config/env';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Handrail — Build real software, one step at a time',
  description: 'Guided learn-by-building platform for engineers. Work locally in your editor, push to GitHub Actions for verification.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const runtimeConfig = getServerPublicRuntimeConfig();
  const serializedConfig = JSON.stringify(runtimeConfig).replace(/</g, '\\u003c');

  return (
    <html lang="en">
      <body className="min-h-screen bg-theme-bg text-theme-fg antialiased font-sans flex flex-col">
        <script
          dangerouslySetInnerHTML={{
            __html: `window.__HANDRAIL_RUNTIME_CONFIG__=${serializedConfig};`,
          }}
        />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
