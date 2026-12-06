import { DietaryTag } from '../models';

// Opciones de clasificación. Ninguna se asigna automáticamente a un producto.

const dietaryTags = [
  { code: 'sin-azucar', name: 'Sin azúcar', color: '#237c52' },
  { code: 'vegano', name: 'Vegano', color: '#237c52' },
  { code: 'vegetariano', name: 'Vegetariano', color: '#5ab585' },
  { code: 'sin-gluten', name: 'Sin gluten', color: '#369a68' },
];

export const seedFoodTaxonomy = async (): Promise<void> => {

  for (const tag of dietaryTags) {
    await DietaryTag.findOrCreate({ where: { code: tag.code }, defaults: tag });
  }
};
