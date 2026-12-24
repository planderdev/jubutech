/**
 * iOS 27 SDK 로 빌드한 앱은 UIScene 수명 주기를 쓰지 않으면 실행 직후 종료된다
 * ("UIScene life cycle is required for apps built with this SDK" — 2026-12-24 시뮬레이터에서 확인).
 * Expo 가 `ExpoAppSceneDelegate` 를 제공하지만 프로젝트 템플릿은 아직 예전 방식이라, prebuild 때 맞춰 준다.
 *  - AppDelegate: 창 생성·React Native 시작을 빼고 `ExpoReactNativeFactoryProvider` 를 따르게 한다
 *  - SceneDelegate(ExpoAppSceneDelegate 하위 클래스)를 추가한다
 *  - Info.plist 에 UIApplicationSceneManifest 를 넣는다
 * 템플릿이 바뀌어 아래 자리를 못 찾으면 조용히 넘어가지 않고 빌드를 멈춘다.
 */
const { withAppDelegate, withInfoPlist } = require("expo/config-plugins");

const CLASS_OLD = "class AppDelegate: ExpoAppDelegate {";
const CLASS_NEW = "class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {";
const START_RE = /#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\(\n\s*withModuleName: "main",\n\s*in: window,\n\s*launchOptions: launchOptions\)\n#endif\n/;
const START_NEW = "    // 창 생성과 React Native 시작은 SceneDelegate(ExpoAppSceneDelegate)가 한다 (plugins/with-ios-scene.js)\n";
const SCENE_CLASS = `
// iOS 27 SDK: UIScene 수명 주기 필수 (plugins/with-ios-scene.js)
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {}
`;

module.exports = function withIosScene(config) {
  config = withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== "swift") throw new Error("with-ios-scene: Swift AppDelegate 가 아닙니다");
    let src = mod.modResults.contents;
    if (!src.includes("class SceneDelegate: ExpoAppSceneDelegate")) {
      if (!src.includes(CLASS_OLD) || !START_RE.test(src)) {
        throw new Error("with-ios-scene: AppDelegate 템플릿이 바뀌었습니다. plugins/with-ios-scene.js 를 새 템플릿에 맞춰 주세요.");
      }
      src = src.replace(CLASS_OLD, CLASS_NEW).replace(START_RE, START_NEW) + SCENE_CLASS;
      mod.modResults.contents = src;
    }
    return mod;
  });
  return withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          { UISceneConfigurationName: "Default Configuration", UISceneDelegateClassName: "SceneDelegate" },
        ],
      },
    };
    return mod;
  });
};
