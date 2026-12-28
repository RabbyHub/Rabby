import Lottie from 'lottie-react';
import React from 'react';
import animationData from '@/ui/assets/animation/animation-create-success.min.json';

const SuccessAnimation = () => (
  <Lottie
    animationData={animationData}
    loop={false}
    style={{ width: 130, height: 130, margin: '0 auto' }}
  />
);

export default SuccessAnimation;
