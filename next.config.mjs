export default {
  output:"standalone",devIndicators:false,
  async rewrites(){return [{source:"/api/:path*",destination:(process.env.HR_API_URL ?? "http://127.0.0.1:44081")+"/api/:path*"}];}
};
