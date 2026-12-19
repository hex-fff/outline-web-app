'use strict';

(() => {
  const TOKEN_KEY = 'outline_token';
  const USER_KEY = 'outline_user';

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch (err) {
      return null;
    }
  }

  function getUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function setAuth(token, user) {
    try {
      if (token) {
        localStorage.setItem(TOKEN_KEY, token);
      }
      if (user) {
        localStorage.setItem(USER_KEY, JSON.stringify(user));
      }
    } catch (err) {
      // Игнорируем ограничения storage в приватных режимах браузера
    }
  }

  function clearAuth() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch (err) {
      // Игнорируем ограничения storage
    }
  }

  async function request(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    let body = options.body;

    if (body !== undefined && typeof body !== 'string') {
      body = JSON.stringify(body);
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    }

    let sentAuth = false;
    if (options.skipAuth !== true) {
      const token = getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        sentAuth = true;
      }
    }

    const response = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body,
      signal: options.signal,
    });

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (err) {
        data = null;
      }
    }

    if (!response.ok) {
      if (
        response.status === 401 &&
        sentAuth &&
        !url.startsWith('/api/auth/login')
      ) {
        clearAuth();
        window.dispatchEvent(
          new CustomEvent('outline:auth-changed', { detail: { user: null } })
        );
      }

      const error = new Error(
        (data && data.error) || 'Ошибка запроса к серверу.'
      );
      error.status = response.status;
      error.details = (data && data.details) || null;
      throw error;
    }

    return data;
  }

  function getCategories() {
    return request('/api/categories');
  }

  function getProducts({ categoryId, search, onlyInStock } = {}, signal) {
    const params = new URLSearchParams();
    if (categoryId) {
      params.set('categoryId', String(categoryId));
    }
    if (typeof search === 'string' && search.trim().length > 0) {
      params.set('search', search.trim());
    }
    if (onlyInStock === true) {
      params.set('onlyInStock', 'true');
    }

    const queryString = params.toString();
    const url = queryString ? `/api/products?${queryString}` : '/api/products';
    return request(url, { signal });
  }

  function getStatuses() {
    return request('/api/statuses');
  }

  function login({ email, password }) {
    return request('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuth: true,
    });
  }

  function register({ fullName, email, phone, password }) {
    return request('/api/auth/register', {
      method: 'POST',
      body: { fullName, email, phone, password },
      skipAuth: true,
    });
  }

  function getMe() {
    return request('/api/auth/me');
  }

  function createOrder(payload) {
    return request('/api/orders', {
      method: 'POST',
      body: payload,
    });
  }

  function getOrders() {
    return request('/api/orders');
  }

  function updateOrderStatus(orderId, statusId) {
    return request(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: { statusId },
    });
  }

  function deleteOrder(orderId) {
    return request(`/api/orders/${orderId}`, {
      method: 'DELETE',
    });
  }

  window.OutlineAPI = {
    getToken,
    getUser,
    setAuth,
    clearAuth,
    request,
    getCategories,
    getProducts,
    getStatuses,
    login,
    register,
    getMe,
    createOrder,
    getOrders,
    updateOrderStatus,
    deleteOrder,
  };
})();
