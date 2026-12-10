// robots.txt genererad via Next 14:s filkonvention (serveras på /robots.txt).
// Tillåter crawling av de publika marknadssidorna men blockerar inloggade/interna ytor
// (admin + (app)-gruppens företagssidor) och auth-/verifieringsbrus. Pekar ut sitemap.
export default function robots() {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin',
        '/oversikt',
        '/annonser',
        '/avsluta',
        '/publicera',
        '/kalender',
        '/profil',
        '/meddelanden',
        '/chatt',
        '/inkorg',
        '/min-profil',
        '/mina-ansokningar',
        '/mina-pass',
        '/verifiera',
        '/inbjudan',
        '/schema',
      ],
    },
    sitemap: 'https://fastgig.se/sitemap.xml',
  };
}
