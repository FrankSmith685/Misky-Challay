import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { getApiErrorMessage } from '@services/api/client';
import { catalogApi } from './services/catalog.service';
import type { RequestStatus } from '@/types/api';
import type { Category, Product } from './types';

export interface CatalogFilters {
  search: string;
  categoryId: number | null;
  /** El constructor es una opción del menú, no una experiencia aislada. */
  productMode: 'ALL' | 'CUSTOM' | 'READY';
  /** Se resuelve en el navegador: los favoritos aun no viven en el backend (M12). */
  onlyFavorites: boolean;
}

interface CatalogState {
  products: Product[];
  categories: Category[];
  filters: CatalogFilters;
  status: RequestStatus;
  error: string | null;
}

const initialFilters: CatalogFilters = {
  search: '',
  categoryId: null,
  productMode: 'ALL',
  onlyFavorites: false,
};

const initialState: CatalogState = {
  products: [],
  categories: [],
  filters: initialFilters,
  status: 'idle',
  error: null,
};

/** El menu depende de la sucursal: lo que esa cocina no prepara no se ofrece (RN-005). */
export const fetchProducts = createAsyncThunk<
  Product[],
  { branchId?: number | null; filters: CatalogFilters },
  { rejectValue: string }
>('catalog/fetchProducts', async ({ branchId, filters }, { rejectWithValue }) => {
  try {
    // Se enumeran los campos porque `onlyFavorites` no viaja al API: se aplica en el cliente.
    const { search, categoryId } = filters;
    return await catalogApi.getProducts({
      search,
      categoryId,
      branchId,
    });
  } catch (error) {
    return rejectWithValue(getApiErrorMessage(error));
  }
});

export const fetchCatalogMeta = createAsyncThunk<
  { categories: Category[] },
  void,
  { rejectValue: string }
>('catalog/fetchMeta', async (_, { rejectWithValue }) => {
  try {
    const categories = await catalogApi.getCategories();
    return { categories };
  } catch (error) {
    return rejectWithValue(getApiErrorMessage(error));
  }
});

const catalogSlice = createSlice({
  name: 'catalog',
  initialState,
  reducers: {
    setFilters: (state, action: PayloadAction<Partial<CatalogFilters>>) => {
      state.filters = { ...state.filters, ...action.payload };
    },
    toggleOnlyFavorites: (state) => {
      state.filters.onlyFavorites = !state.filters.onlyFavorites;
    },
    resetFilters: (state) => {
      state.filters = initialFilters;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchProducts.pending, (state) => {
        state.status = 'loading';
      })
      .addCase(fetchProducts.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.products = action.payload;
        state.error = null;
      })
      .addCase(fetchProducts.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload ?? 'No se pudo cargar el menu';
      })
      .addCase(fetchCatalogMeta.fulfilled, (state, action) => {
        state.categories = action.payload.categories;
      });
  },
});

export const {
  setFilters,
  toggleOnlyFavorites,
  resetFilters,
} = catalogSlice.actions;

export default catalogSlice.reducer;
