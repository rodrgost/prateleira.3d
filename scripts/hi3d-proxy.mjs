function stripResponseCredentials(response) {
  delete response.headers['set-cookie']
  delete response.headers['www-authenticate']
  response.headers['cache-control'] = 'no-store'
}

/** @type {Record<string, import('vite').ProxyOptions>} */
export const hi3dProxy = {
  '^/api/hi3d/(auth/token|submit-task|query-task)(\\?|$)': {
    target: 'https://api.hitem3d.ai',
    changeOrigin: true,
    rewrite: (path) => path.replace('/api/hi3d', '/open-api/v1'),
    configure(proxy) {
      proxy.on('proxyReq', (request) => request.removeHeader('cookie'))
      proxy.on('proxyRes', stripResponseCredentials)
    },
  },
  '/api/hi3d/model-file/': {
    target: 'https://hitem3dstatic.zaohaowu.net',
    changeOrigin: true,
    rewrite: (path) => path.replace('/api/hi3d/model-file', ''),
    configure(proxy) {
      proxy.on('proxyReq', (request) => {
        request.removeHeader('cookie')
        request.removeHeader('authorization')
      })
      proxy.on('proxyRes', stripResponseCredentials)
    },
  },
}
