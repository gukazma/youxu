const HOME = 'https://pm.example.com'

/** 只认本站的路径，防止别人拼一个带外站地址的分享卡片。 */
function toUrl(path) {
  return HOME + (/^\/(?![\/\\])/.test(path || '') ? path : '/')
}

Page({
  data: { src: '', failed: false },

  onLoad(query) {
    this.setData({ src: toUrl(query.path ? decodeURIComponent(query.path) : '/') })
  },

  onError() {
    this.setData({ failed: true })
  },

  retry() {
    this.setData({ failed: false, src: '' }, () => this.setData({ src: toUrl('/') }))
  },

  /** 在某个需求或项目页点分享，同事点开就是那一页；没权限的人点开也看不到内容。 */
  onShareAppMessage({ webViewUrl }) {
    const path = webViewUrl && webViewUrl.startsWith(HOME) ? webViewUrl.slice(HOME.length) || '/' : '/'
    return { title: '有序', path: `/pages/index/index?path=${encodeURIComponent(path)}` }
  }
})
