import { useEffect, useState } from 'react';
import { catalogApi } from '@features/catalog/services/catalog.service';
import type { Product } from '@features/catalog/types';
import { getApiErrorMessage } from '@services/api/client';
import { selectCustomCakeProduct } from '../customCakeProduct';

export function useCustomCakeProduct() {
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void catalogApi
      .getProducts()
      .then((products) => {
        if (active) setProduct(selectCustomCakeProduct(products));
      })
      .catch((cause) => {
        if (active) {
          setProduct(null);
          setError(getApiErrorMessage(cause));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  return { product, loading, error, retry: () => setAttempt((value) => value + 1) };
}
