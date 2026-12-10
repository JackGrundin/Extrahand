// sitemap.xml genererad via Next 14:s filkonvention (serveras på /sitemap.xml).
// Listar de publika, indexerbara sidorna med absoluta URL:er. Inloggade/interna sidor
// hålls utanför (se robots.js). Domänen och sidlistan bor på ett ställe här.
export default function sitemap() {
  const bas = 'https://fastgig.se';
  const nu = new Date();
  return [
    { url: `${bas}/`, lastModified: nu, changeFrequency: 'weekly', priority: 1 },
    { url: `${bas}/om-oss`, lastModified: nu, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${bas}/kontakt`, lastModified: nu, changeFrequency: 'monthly', priority: 0.6 },
    {
      url: `${bas}/integritetspolicy`,
      lastModified: nu,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    { url: `${bas}/registrera`, lastModified: nu, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${bas}/logga-in`, lastModified: nu, changeFrequency: 'monthly', priority: 0.5 },
  ];
}
