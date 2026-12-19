#version 300 es
// Вершинный шейдер fullscreen-треугольника.
// ПОЛНЫЙ исходник: этот файл не склеивается с common.glsl, поэтому #version
// и precision объявлены здесь. #version ОБЯЗАН быть первой строкой файла —
// любой символ перед ним, включая комментарий, даёт ошибку компиляции
// "#version directive must occur on the first line of the shader".
precision highp float;

layout(location = 0) in vec2 aPos;

out vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
