<template>
  <div class="details-container">
    <!-- 视频播放器 -->
    <div class="video-player">
      <!-- 视频加载遮罩 -->
      <div v-if="loading" class="video-loading-mask">
        <div class="loading-spinner"></div>
        <div class="loading-text">视频加载中...</div>
      </div>

      <video
        ref="videoRef"
        class="video-element"
        :src="videoUrl"
        controls
        autoplay
        @play="onPlay"
        @pause="onPause"
        @ended="onEnded"
        @fullscreenchange="onFullscreenChange"
        @webkitfullscreenchange="onFullscreenChange"
        @error="onVideoError"
      ></video>
    </div>

    <!-- 错误提示 -->
    <div v-if="error" class="error-container">
      <div class="error-text">{{ errorMessage }}</div>
      <button class="retry-btn" @click="retryPlay">重试</button>
    </div>

    <!-- 视频信息 -->
    <div v-else class="video-info">
      <h2>{{ videoTitle }}</h2>
      <p>{{ movie.vodTime }}</p>

      <!-- 影视信息标签 -->
      <div class="movie-tags">
        <div v-if="movie.vodArea" class="tag-item">{{ movie.vodArea }}</div>
        <div v-if="movie.vodLang" class="tag-item">{{ movie.vodLang }}</div>
        <div v-if="movie.vodType" class="tag-item">{{ movie.vodType }}</div>
      </div>

      <!-- 影片简介 -->
      <div class="movie-description">
        <h3>简介：</h3>
        <p>{{ movie.vodContent || "暂无简介" }}</p>
      </div>
    </div>

    <!-- 集数选择区域 -->
    <div
      v-if="!error && movie.playList && movie.playList.length > 0"
      class="episode-section"
    >
      <!-- 集数列表标题 -->
      <div class="episode-header" @click="toggleEpisodeList">
        <h3>选集</h3>
        <div class="toggle-icon">{{ showEpisodeList ? "▲" : "▼" }}</div>
      </div>

      <!-- 集数列表 -->
      <div v-if="showEpisodeList" class="episode-list">
        <div
          v-for="(episode, index) in movie.playList"
          :key="index"
          class="episode-item"
          :class="{ focused: focusedEpisode === index }"
          @click="switchEpisode(index)"
        >
          <div class="episode-name">
            {{ episode.html || `第${index + 1}集` }}
          </div>
        </div>
      </div>
    </div>

    <!-- 操作按钮 -->
    <div v-if="!error" class="action-buttons">
      <button
        class="action-btn"
        :class="{ focused: focusedBtn === 0 }"
        @click="togglePlay"
      >
        {{ isPlaying ? "暂停" : "播放" }}
      </button>
      <button
        class="action-btn"
        :class="{ focused: focusedBtn === 1 }"
        @click="toggleFullscreen"
      >
        {{ isFullscreen ? "退出全屏" : "全屏播放" }}
      </button>
      <button
        class="action-btn"
        :class="{ focused: focusedBtn === 2 }"
        @click="backToHome"
      >
        返回首页
      </button>
    </div>
  </div>
</template>

<script>
export default {
  data() {
    return {
      videoId: "",
      videoTitle: "",
      videoUrl: "",
      isPlaying: false,
      isFullscreen: false,
      focusedBtn: 0,
      loading: true,
      error: false,
      errorMessage: "",
      showEpisodeList: false,
      currentEpisode: 0,
      videoLoaded: false,
      movie: {
        vodName: "",
        vodTime: "",
        vodPic: "",
        vodPlayFrom: "",
        vodPlayUrls: "",
        playList: [],
      },
      focusedEpisode: null,
      vodPlayFrom: "",
    };
  },
  mounted() {
    // 获取路由参数
    const { id, vodPlayFrom } = this.$route.query;
    this.videoId = id;
    this.vodPlayFrom = vodPlayFrom;

    // 从API获取视频详情
    this.getVideoDetail();

    // 监听键盘事件
    document.addEventListener("keydown", this.handleKeyDown);
  },
  beforeUnmount() {
    // 移除键盘事件监听
    document.removeEventListener("keydown", this.handleKeyDown);
    // 退出全屏
    if (this.isFullscreen) {
      this.exitFullscreen();
    }
  },
  methods: {
    /**
     * 从API获取视频详情
     */
    getVideoDetail() {
      this.loading = true;
      this.error = false;
      this.errorMessage = "";

      // 调用API获取视频详情
      uni.request({
        url: `http://47.112.30.90/api/video/detail?vodId=${this.videoId}&code=${this.vodPlayFrom}`,
        method: "GET",
        timeout: 10000,
        success: (res) => {
          if (res.statusCode === 200) {
            const data = res.data;
            console.log("视频详情数据:", data);
            this.movie = data;
            this.videoTitle = data.vodName;
            this.videoUrl =
              data.playList && data.playList.length > 0
                ? data.playList[0].url
                : this.videoUrl;
            this.loading = false;
            this.error = false;
          } else {
            console.error("视频详情请求失败:", res);
            this.error = true;
            this.errorMessage = `请求失败，状态码: ${res.statusCode}`;
            this.loading = false;
          }
        },
        fail: (err) => {
          console.error("视频详情请求失败:", err);
          let errorMsg = "网络错误，无法加载";
          if (err.errMsg && err.errMsg.includes("timeout")) {
            errorMsg = "请求超时，请重试";
          }
          this.error = true;
          this.errorMessage = errorMsg;
          this.loading = false;
        },
      });
    },

    onPlay() {
      this.isPlaying = true;
    },
    onPause() {
      this.isPlaying = false;
    },
    onEnded() {
      this.isPlaying = false;
    },
    onFullscreenChange() {
      this.isFullscreen =
        !!document.fullscreenElement || !!document.webkitFullscreenElement;
    },
    togglePlay() {
      const video = this.$refs.videoRef;
      if (video) {
        if (this.isPlaying) {
          video.pause();
        } else {
          video.play();
        }
      }
    },
    toggleFullscreen() {
      if (this.isFullscreen) {
        this.exitFullscreen();
      } else {
        this.enterFullscreen();
      }
    },

    /**
     * 视频播放错误处理
     */
    onVideoError() {
      console.error("视频播放错误");
      this.error = true;
      this.errorMessage = "视频播放失败";
      this.loading = false;
    },
    enterFullscreen() {
      const video = this.$refs.videoRef;
      if (video) {
        if (video.requestFullscreen) {
          video.requestFullscreen();
        } else if (video.webkitRequestFullscreen) {
          video.webkitRequestFullscreen();
        } else if (video.msRequestFullscreen) {
          video.msRequestFullscreen();
        }
      }
    },
    exitFullscreen() {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      } else if (document.msExitFullscreen) {
        document.msExitFullscreen();
      }
    },
    backToHome() {
      this.$router.back();
    },
    handleKeyDown(e) {
      switch (e.keyCode) {
        case 37: // 左箭头
          if (this.focusedBtn > 0) {
            this.focusedBtn--;
          } else {
            this.focusedBtn = 2;
          }
          break;
        case 39: // 右箭头
          if (this.focusedBtn < 2) {
            this.focusedBtn++;
          } else {
            this.focusedBtn = 0;
          }
          break;
        case 13: // 回车键
          if (this.focusedBtn === 0) {
            this.togglePlay();
          } else if (this.focusedBtn === 1) {
            this.toggleFullscreen();
          } else if (this.focusedBtn === 2) {
            this.backToHome();
          }
          break;
        case 27: // ESC键
          if (this.isFullscreen) {
            this.exitFullscreen();
          } else {
            this.backToHome();
          }
          break;
        default:
          break;
      }
    },

    /**
     * 切换集数
     */
    switchEpisode(index) {
      this.currentEpisode = index;
      this.videoUrl = this.movie.playList[index].url;
      this.showEpisodeList = false;
    },

    /**
     * 切换集数列表显示
     */
    toggleEpisodeList() {
      this.showEpisodeList = !this.showEpisodeList;
    },

    /**
     * 重试加载
     */
    retryPlay() {
      this.error = false;
      this.getVideoDetail();
    },
  },
};
</script>

<style scoped>
.details-container {
  width: 100vw;
  height: 100vh;
  background-color: #000;
  color: #fff;
  padding: 20px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.video-player {
  width: 100%;
  height: 60vh;
  margin-bottom: 20px;
  background-color: #111;
  border-radius: 5px;
  overflow: hidden;
  position: relative;
}

/* 视频加载遮罩 */
.video-loading-mask {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: rgba(0, 0, 0, 0.8);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  z-index: 10;
}

.loading-spinner {
  width: 40px;
  height: 40px;
  border: 4px solid #f0f0f0;
  border-top-color: #1989fa;
  border-radius: 50%;
  margin-bottom: 15px;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}

.loading-text {
  font-size: 18px;
  color: #fff;
}

.video-element {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

/* 错误提示 */
.error-container {
  background-color: #222;
  padding: 20px;
  border-radius: 5px;
  margin-bottom: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.error-text {
  font-size: 18px;
  color: #ff4d4f;
  margin-bottom: 15px;
}

.retry-btn {
  padding: 10px 20px;
  font-size: 16px;
  background-color: #1989fa;
  color: #fff;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  transition: all 0.3s ease;
}

.retry-btn:hover {
  background-color: #007aff;
}

.video-info {
  margin-bottom: 20px;
  background-color: #111;
  padding: 20px;
  border-radius: 5px;
}

.video-info h2 {
  font-size: 24px;
  margin-bottom: 10px;
  color: #fff;
}

.video-info p {
  font-size: 16px;
  color: #ccc;
  margin-bottom: 15px;
}

/* 影视信息标签 */
.movie-tags {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
  flex-wrap: wrap;
}

.tag-item {
  padding: 5px 15px;
  background-color: #222;
  color: #fff;
  border-radius: 15px;
  font-size: 14px;
  border: 1px solid #444;
}

/* 影片简介 */
.movie-description {
  background-color: #222;
  padding: 15px;
  border-radius: 5px;
  margin-bottom: 20px;
}

.movie-description h3 {
  font-size: 18px;
  margin-bottom: 10px;
  color: #fff;
}

.movie-description p {
  font-size: 16px;
  color: #ccc;
  line-height: 1.5;
}

/* 集数选择区域 */
.episode-section {
  background-color: #111;
  padding: 20px;
  border-radius: 5px;
  margin-bottom: 20px;
}

.episode-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  cursor: pointer;
  padding: 10px 0;
  border-bottom: 1px solid #333;
  margin-bottom: 15px;
}

.episode-header h3 {
  font-size: 20px;
  color: #fff;
  margin: 0;
}

.toggle-icon {
  font-size: 16px;
  color: #ccc;
  transition: all 0.3s ease;
}

/* 集数列表 */
.episode-list {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  max-height: 200px;
  overflow-y: auto;
  padding: 10px 0;
}

.episode-item {
  padding: 10px 20px;
  background-color: #222;
  color: #fff;
  border-radius: 5px;
  cursor: pointer;
  transition: all 0.3s ease;
  border: 2px solid transparent;
  min-width: 100px;
  text-align: center;
}

.episode-item.focused {
  border-color: #1989fa;
  box-shadow: 0 0 10px rgba(25, 137, 250, 0.5);
  background-color: #333;
  transform: scale(1.05);
}

.episode-name {
  font-size: 16px;
  color: #fff;
}

.action-buttons {
  display: flex;
  gap: 20px;
}

.action-btn {
  padding: 15px 30px;
  font-size: 20px;
  background-color: #222;
  color: #fff;
  border: 2px solid transparent;
  border-radius: 5px;
  cursor: pointer;
  transition: all 0.3s ease;
  min-width: 150px;
}

.action-btn.focused {
  border-color: #1989fa;
  box-shadow: 0 0 15px rgba(25, 137, 250, 0.5);
  transform: scale(1.05);
  background-color: #333;
}

.action-btn:hover {
  background-color: #333;
}

/* 全屏样式 */
:fullscreen .video-element {
  width: 100vw;
  height: 100vh;
  object-fit: cover;
}

:-webkit-full-screen .video-element {
  width: 100vw;
  height: 100vh;
  object-fit: cover;
}
</style>