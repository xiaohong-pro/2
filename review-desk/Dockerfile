# syntax=docker/dockerfile:1

# ---------- 构建阶段：Maven + JDK 17 打包可执行 jar ----------
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
# 先只拷 pom.xml 预热依赖缓存（源码变化不会重复下载依赖）
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B -q -DskipTests package

# ---------- 运行阶段：仅带 JRE 17 的轻量镜像 ----------
FROM eclipse-temurin:17-jre
WORKDIR /app
ENV TZ=Asia/Shanghai \
    JAVA_OPTS="-Xms256m -Xmx512m" \
    SPRING_PROFILES_ACTIVE=mysql
COPY --from=build /build/target/review-desk.jar /app/review-desk.jar
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar /app/review-desk.jar"]
