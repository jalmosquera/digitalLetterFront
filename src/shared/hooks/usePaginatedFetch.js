import { useState, useEffect, useCallback, useRef } from 'react';
import api from '@shared/services/api';

/**
 * Hook personalizado para hacer fetch de datos paginados desde la API
 * @param {string} baseUrl - URL base del endpoint (sin parámetros de paginación)
 * @param {number} initialPageSize - Tamaño de página inicial (default: 10)
 * @param {object} filters - Objeto con filtros adicionales (ej: { search: 'texto' })
 * @returns {object} - { data, loading, error, currentPage, pageSize, totalCount, setPage, setPageSize, refetch }
 */
const usePaginatedFetch = (baseUrl, initialPageSize = 10, externalFilters = {}, getPage = api.get) => {
  const pending = useRef(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [totalCount, setTotalCount] = useState(0);

  // Serializar filtros para comparación estable
  const filtersString = JSON.stringify(externalFilters);
  const prevFiltersStringRef = useRef(filtersString);

  // Resetear página cuando cambien los filtros
  useEffect(() => {
    if (prevFiltersStringRef.current !== filtersString) {
      prevFiltersStringRef.current = filtersString;
      setCurrentPage(1);
    }
  }, [filtersString]);

  const fetchData = useCallback(async () => {
    pending.current?.abort();
    if (!baseUrl) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    try {
      setLoading(true);
      setError(null);

      // Construir URL con parámetros de paginación y filtros
      const separator = baseUrl.includes('?') ? '&' : '?';
      let url = `${baseUrl}${separator}page=${currentPage}&page_size=${pageSize}`;

      // Parsear filtros desde string
      const filters = JSON.parse(filtersString);

      // Agregar filtros a la URL
      Object.keys(filters).forEach(key => {
        if (filters[key] !== null && filters[key] !== undefined && filters[key] !== '') {
          url += `&${key}=${encodeURIComponent(filters[key])}`;
        }
      });

      const response = await getPage(url, { signal });
      if (signal.aborted) return;

      setData(response.data);
      setTotalCount(response.data.count || 0);
      setError(null);
    } catch (err) {
      if (signal.aborted) return;
      const errorMessage =
        err.response?.data?.message ||
        err.response?.data?.detail ||
        err.message ||
        'Error al cargar datos';
      setError(errorMessage);
      setData(null);
      console.error('Error en usePaginatedFetch:', err);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [baseUrl, currentPage, pageSize, filtersString, getPage]);

  useEffect(() => {
    fetchData();
    return () => pending.current?.abort();
  }, [fetchData]);

  const setPage = useCallback((page) => {
    setCurrentPage(page);
  }, []);

  const refetch = useCallback(() => {
    fetchData();
  }, [fetchData]);

  return {
    data,
    loading,
    error,
    currentPage,
    pageSize,
    totalCount,
    setPage,
    setPageSize,
    refetch,
  };
};

export default usePaginatedFetch;
