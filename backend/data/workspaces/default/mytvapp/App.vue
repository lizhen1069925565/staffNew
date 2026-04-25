<template>
  <view class="app-container">
    <view class="app-content">
      <router-view />
    </view>
  </view>
</template>

<script>
export default {
  onLaunch() {
    console.log('App Launch')
  },
  onShow() {
    console.log('App Show')
  },
  onHide() {
    console.log('App Hide')
  }
}
</script>

<style>
/* 全局样式 */
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: Arial, sans-serif;
  background-color: #000;
  color: #fff;
  overflow: hidden;
}

.app-container {
  width: 100vw;
  height: 100vh;
  background-color: #000;
  color: #fff;
}
</style>