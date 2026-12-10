import type { CategoryId } from '../types';

export interface Category {
  label: string;
  one: string;
  color: string;
  blurb: string;
}

export const CATEGORIES: Record<CategoryId, Category> = {
  beach: { label: 'Beaches', one: 'Beach & coast', color: '#1E8C9E', blurb: 'Sand, surf & sunrise' },
  heritage: { label: 'Heritage', one: 'Museum & memorial', color: '#B4472B', blurb: 'Submarine, aircraft & memorials' },
  nature: { label: 'Hills & Nature', one: 'Hills & nature', color: '#4E8B3A', blurb: 'Viewpoints, parks & forests' },
  temple: { label: 'Temples', one: 'Temple & pilgrimage', color: '#C98A16', blurb: 'Hilltop shrines' },
  modern: { label: 'Port & Modern', one: 'Port & modern city', color: '#4A5BA8', blurb: 'Cranes, ships & tech towers' },
};

export const CATEGORY_ORDER: CategoryId[] = ['beach', 'heritage', 'nature', 'temple', 'modern'];
