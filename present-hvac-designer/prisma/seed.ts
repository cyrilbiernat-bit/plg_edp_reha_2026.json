// Seed de démonstration : une organisation, un utilisateur, les templates
// et quelques éléments de la bibliothèque métier CVC/Plomberie.
// Usage : npm run db:seed (nécessite DATABASE_URL renseignée + migration appliquée).

import { PrismaClient, LibraryCategory, TemplateCategory } from '@prisma/client';
import { HVAC_LIBRARY } from '../src/lib/hvac-library/catalog';
import { TEMPLATES } from '../src/lib/templates/catalog';

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.upsert({
    where: { id: 'org_demo' },
    update: {},
    create: {
      id: 'org_demo',
      name: 'Bureau d\'études Démo',
      plan: 'PRO',
      brandKit: {
        create: {
          colorPrimary: '#0B5FFF',
          colorSecondary: '#0A2540',
          colorAccent: '#00C2A8',
          fontHeading: 'Inter',
          fontBody: 'Inter',
        },
      },
    },
  });

  await prisma.user.upsert({
    where: { email: 'demo@present-hvac.app' },
    update: {},
    create: {
      email: 'demo@present-hvac.app',
      name: 'Ingénieur Démo',
      role: 'OWNER',
      organizationId: org.id,
    },
  });

  for (const item of HVAC_LIBRARY) {
    await prisma.libraryItem.upsert({
      where: { key: item.key },
      update: {},
      create: {
        key: item.key,
        category: item.category as LibraryCategory,
        label: item.label,
        description: item.description,
        tags: item.tags,
      },
    });
  }

  for (const tpl of TEMPLATES) {
    await prisma.template.upsert({
      where: { key: tpl.key },
      update: {},
      create: {
        key: tpl.key,
        name: tpl.name,
        category: tpl.category as TemplateCategory,
        description: tpl.description,
        slidesSpec: tpl.sections as unknown as object,
      },
    });
  }

  console.log(`Seed OK — organisation ${org.name}, ${HVAC_LIBRARY.length} éléments bibliothèque, ${TEMPLATES.length} templates.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
