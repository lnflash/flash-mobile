# ONNX Runtime 1.23.0 for FlashSpeech, taken from Microsoft's NuGet package.
#
# The trunk podspec for onnxruntime-c downloads from download.onnxruntime.ai, whose
# TLS certificate no longer matches the host, so `pod install` fails on every
# machine without a warm cache. NuGet carries the same Microsoft release (the same
# 1.23.0 static xcframework and the same eleven headers), so this spec keeps the
# trunk spec's settings and only changes where the archive comes from. The sha256
# pins the exact package.
Pod::Spec.new do |s|
  s.name = 'onnxruntime-c'
  s.version = '1.23.0'
  s.summary = 'ONNX Runtime C/C++ Pod'
  s.description = 'A pod for the ONNX Runtime C/C++ library.'
  s.homepage = 'https://onnxruntime.ai'
  s.license = { :type => 'MIT', :file => 'LICENSE' }
  s.authors = { 'ONNX Runtime' => 'onnxruntime@microsoft.com' }
  s.source = {
    :http => 'https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.23.0/microsoft.ml.onnxruntime.1.23.0.nupkg',
    :type => 'zip',
    :sha256 => 'cadbf21358de4b6002eddce08329465071271d52bb1483779f6f09670af281fc'
  }
  # Unpack the iOS xcframework, lay the headers out as the trunk pod does, and drop
  # the other platforms' runtimes so the pod cache stays small.
  s.prepare_command = <<-CMD
    set -e
    unzip -q -o runtimes/ios/native/onnxruntime.xcframework.zip
    mkdir -p Headers
    cp onnxruntime.xcframework/ios-arm64/onnxruntime.framework/Headers/*.h Headers/
    find . -mindepth 1 -maxdepth 1 ! -name onnxruntime.xcframework ! -name Headers ! -name LICENSE -exec rm -rf {} +
  CMD
  s.ios.deployment_target = '15.1'
  s.vendored_frameworks = 'onnxruntime.xcframework'
  s.static_framework = true
  s.weak_frameworks = 'CoreML'
  s.source_files = 'Headers/*.h'
  s.preserve_paths = 'LICENSE'
  s.libraries = 'c++'
  s.pod_target_xcconfig = { 'OTHER_CPLUSPLUSFLAGS' => '-fvisibility=hidden -fvisibility-inlines-hidden' }
end
