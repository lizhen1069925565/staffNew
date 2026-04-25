import { createApp } from 'vue'

import { createRouter, createWebHistory } from 'vue-router'

// 导入uni对象模拟

import uni from './src/uni-mock.js'

import App from './App.vue'

import IndexPage from './pages/index/index.vue'

import DetailsPage from './pages/details/details.vue'

// 将uni对象挂载到全局

globalThis.uni = uni;

// 创建路由实例

const router = createRouter({

history: createWebHistory(),

routes: [

{

path: '/',

name: 'Index',

component: IndexPage

},

{

path: '/details',

name: 'Details',

component: DetailsPage

}

]

})

// 创建应用实例

const app = createApp(App)

// 使用路由

app.use(router)

// 挂载应用

app.mount('#app')