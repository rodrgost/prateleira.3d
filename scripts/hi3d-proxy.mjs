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

// Fixed upstreams keep credentials isolated to the selected provider.
for (const [provider, target, prefix, routes, assetHost] of [
  ['meshy', 'https://api.meshy.ai', '/openapi/v1', 'image-to-3d(?:/[^/?]+)?', 'assets.meshy.ai'],
  ['tripo', 'https://openapi.tripo3d.ai', '/v3', 'files|generation/image-to-model|tasks/[^/?]+', 'cdn.tripo3d.ai'],
]) {
  hi3dProxy[`^/api/${provider}/(${routes})(\\?|$)`] = {
    target,
    changeOrigin: true,
    rewrite: path => path.replace(`/api/${provider}`, prefix),
    configure(proxy) {
      proxy.on('proxyReq', request => request.removeHeader('cookie'))
      proxy.on('proxyRes', stripResponseCredentials)
    },
  }
  hi3dProxy[`/api/${provider}/model-file/`] = {
    target: `https://${assetHost}`,
    changeOrigin: true,
    rewrite: path => path.replace(`/api/${provider}/model-file`, ''),
    configure(proxy) {
      proxy.on('proxyReq', request => {
        request.removeHeader('cookie')
        request.removeHeader('authorization')
      })
      proxy.on('proxyRes', stripResponseCredentials)
    },
  }
}
